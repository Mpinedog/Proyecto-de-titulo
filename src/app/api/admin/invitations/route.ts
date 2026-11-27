import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { isValidEmail, normalizeEmail } from "@/lib/studentIdentity";
import { invitationLink, invitationStatus, isInvitableRole, newInviteToken } from "@/lib/invitations";

// 11-oct-2026: invitaciones (solo ADMIN). Reemplaza al antiguo POST
// /api/admin/users, que creaba cuentas con la contraseña "demo1234": ahora la
// cuenta la crea la persona invitada al aceptar, con su propia contraseña.
// Ver src/lib/invitations.ts.

async function requireAdmin() {
    const session = await getSession();
    return session?.role === "ADMIN" ? session : null;
}

export async function GET() {
    if (!(await requireAdmin())) return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });

    const invitations = await prisma.invitation.findMany({
        orderBy: { createdAt: "desc" },
        take: 200,
        select: {
            id: true, email: true, name: true, role: true, createdAt: true, expiresAt: true,
            acceptedAt: true, revokedAt: true, invitedBy: { select: { name: true } },
        },
    });
    const now = Date.now();
    return NextResponse.json({
        success: true,
        invitations: invitations.map((inv) => ({ ...inv, status: invitationStatus(inv, now) })),
    });
}

export async function POST(request: NextRequest) {
    const admin = await requireAdmin();
    if (!admin) return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });

    const body = await request.json().catch(() => null) as { email?: unknown; name?: unknown; role?: unknown } | null;
    const email = normalizeEmail(String(body?.email ?? ""));
    const name = String(body?.name ?? "").trim() || null;
    const role = body?.role ?? "PROFESSOR";

    if (!isValidEmail(email)) {
        return NextResponse.json({ success: false, error: "Ingresa un correo válido." }, { status: 400 });
    }
    if (!isInvitableRole(role)) {
        return NextResponse.json({ success: false, error: "Solo se puede invitar a profesores o administradores." }, { status: 400 });
    }

    const existing = await prisma.user.findUnique({ where: { email }, select: { role: true } });
    if (existing && existing.role !== "STUDENT") {
        return NextResponse.json({ success: false, error: "Ya existe una cuenta con ese correo." }, { status: 409 });
    }
    if (existing) {
        return NextResponse.json(
            { success: false, error: "Ese correo pertenece a un alumno matriculado. Los alumnos no tienen acceso a la plataforma." },
            { status: 409 },
        );
    }

    const { token, tokenHash, expiresAt } = newInviteToken();
    const invitation = await prisma.$transaction(async (tx) => {
        // Una sola invitación vigente por correo: las anteriores se anulan.
        await tx.invitation.updateMany({
            where: { email, acceptedAt: null, revokedAt: null },
            data: { revokedAt: new Date() },
        });
        return tx.invitation.create({
            data: { email, name, role, tokenHash, expiresAt, invitedById: admin.id },
            select: { id: true, email: true, name: true, role: true, expiresAt: true },
        });
    });
    await logActivity({ userId: admin.id, action: "admin.invitation_created", details: { email: invitation.email, role: invitation.role } });

    return NextResponse.json(
        { success: true, invitation, link: invitationLink(request.nextUrl.origin, token) },
        { status: 201 },
    );
}
