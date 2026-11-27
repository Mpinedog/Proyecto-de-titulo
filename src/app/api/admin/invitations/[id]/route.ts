import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { invitationLink, invitationStatus, newInviteToken } from "@/lib/invitations";

// 11-oct-2026: acciones sobre una invitación (solo ADMIN).
// POST   → regenera el link (token y vencimiento nuevos; el link anterior deja
//          de servir). Como en la base solo está el hash, es la única forma de
//          volver a obtener un link.
// DELETE → anula la invitación.

async function requireAdmin() {
    const session = await getSession();
    return session?.role === "ADMIN" ? session : null;
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const admin = await requireAdmin();
    if (!admin) return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
    const { id } = await context.params;

    const current = await prisma.invitation.findUnique({ where: { id }, select: { acceptedAt: true, email: true } });
    if (!current) return NextResponse.json({ success: false, error: "Invitación no encontrada" }, { status: 404 });
    if (current.acceptedAt) {
        return NextResponse.json({ success: false, error: "Esta invitación ya se usó: la cuenta existe." }, { status: 409 });
    }
    const existingUser = await prisma.user.findUnique({ where: { email: current.email }, select: { id: true } });
    if (existingUser) {
        return NextResponse.json({ success: false, error: "Ya existe una cuenta con ese correo." }, { status: 409 });
    }

    const { token, tokenHash, expiresAt } = newInviteToken();
    await prisma.invitation.update({ where: { id }, data: { tokenHash, expiresAt, revokedAt: null } });
    await logActivity({ userId: admin.id, action: "admin.invitation_created", details: { email: current.email, renewed: true } });
    return NextResponse.json({ success: true, link: invitationLink(request.nextUrl.origin, token), expiresAt });
}

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const admin = await requireAdmin();
    if (!admin) return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
    const { id } = await context.params;

    const current = await prisma.invitation.findUnique({ where: { id } });
    if (!current) return NextResponse.json({ success: false, error: "Invitación no encontrada" }, { status: 404 });
    if (invitationStatus(current) === "accepted") {
        return NextResponse.json(
            { success: false, error: "La invitación ya se usó. Para quitar el acceso, elimina la cuenta." },
            { status: 409 },
        );
    }
    await prisma.invitation.update({ where: { id }, data: { revokedAt: current.revokedAt ?? new Date() } });
    await logActivity({ userId: admin.id, action: "admin.invitation_revoked", details: { email: current.email } });
    return NextResponse.json({ success: true });
}
