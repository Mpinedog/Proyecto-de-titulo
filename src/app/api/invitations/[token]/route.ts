import { NextRequest, NextResponse } from "next/server";
import { logActivity, requestIp } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { buildSessionCookie, SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS } from "@/lib/session";
import { hashPassword, passwordProblem } from "@/lib/password";
import { DEFAULT_PROFESSOR_COST_LIMIT_USD } from "@/lib/costLimit";
import {
    hashInviteToken,
    invitationStatus,
    isWellFormedToken,
    unusableInvitationMessage,
} from "@/lib/invitations";

// 11-oct-2026: aceptación de una invitación (pública: se llega desde el link).
// GET  → datos de la invitación (correo, nombre sugerido, rol) si está vigente.
// POST → { name, password }: crea la cuenta, marca la invitación como usada e
//        inicia la sesión. Es el ÚNICO camino para crear una cuenta con acceso.
// El token tiene 256 bits aleatorios: no se puede adivinar, así que no hace
// falta un límite de intentos como en el login.

const ROLE_LABELS: Record<string, string> = { PROFESSOR: "Profesor", ADMIN: "Administrador" };

async function findInvitation(token: string) {
    if (!isWellFormedToken(token)) return null;
    return prisma.invitation.findUnique({ where: { tokenHash: hashInviteToken(token) } });
}

export async function GET(_request: NextRequest, context: { params: Promise<{ token: string }> }) {
    const { token } = await context.params;
    const invitation = await findInvitation(token);
    if (!invitation) {
        return NextResponse.json({ success: false, error: "El link de invitación no es válido." }, { status: 404 });
    }
    const status = invitationStatus(invitation);
    if (status !== "pending") {
        return NextResponse.json({ success: false, status, error: unusableInvitationMessage(status) }, { status: 410 });
    }
    return NextResponse.json({
        success: true,
        invitation: {
            email: invitation.email,
            name: invitation.name,
            role: invitation.role,
            roleLabel: ROLE_LABELS[invitation.role] ?? invitation.role,
            expiresAt: invitation.expiresAt,
        },
    });
}

export async function POST(request: NextRequest, context: { params: Promise<{ token: string }> }) {
    const { token } = await context.params;
    const body = await request.json().catch(() => null) as { name?: unknown; password?: unknown } | null;
    const name = String(body?.name ?? "").trim().replace(/\s+/g, " ");
    const password = typeof body?.password === "string" ? body.password : "";

    const invitation = await findInvitation(token);
    if (!invitation) {
        return NextResponse.json({ success: false, error: "El link de invitación no es válido." }, { status: 404 });
    }
    const status = invitationStatus(invitation);
    if (status !== "pending") {
        return NextResponse.json({ success: false, error: unusableInvitationMessage(status) }, { status: 410 });
    }
    if (name.length < 3) {
        return NextResponse.json({ success: false, error: "Ingresa tu nombre completo." }, { status: 400 });
    }
    const problem = passwordProblem(password, invitation.email);
    if (problem) return NextResponse.json({ success: false, error: problem }, { status: 400 });

    try {
        const user = await prisma.$transaction(async (tx) => {
            // Marcar la invitación primero y solo si sigue pendiente: si dos
            // pestañas aceptan a la vez, la segunda no encuentra nada que marcar.
            const claimed = await tx.invitation.updateMany({
                where: { id: invitation.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
                data: { acceptedAt: new Date() },
            });
            if (claimed.count !== 1) throw new InvitationGone();

            if (await tx.user.findUnique({ where: { email: invitation.email }, select: { id: true } })) {
                throw new AccountExists();
            }
            const created = await tx.user.create({
                data: {
                    email: invitation.email, name, role: invitation.role, password: hashPassword(password),
                    // 29-nov-2026: los profesores parten con tope de gasto en IA; el ADMIN no tiene.
                    costLimitUsd: invitation.role === "PROFESSOR" ? DEFAULT_PROFESSOR_COST_LIMIT_USD : null,
                },
                select: { id: true, name: true, role: true },
            });
            await tx.invitation.update({ where: { id: invitation.id }, data: { userId: created.id } });
            // 26-nov-2026: cursos a los que se le dio acceso antes de crear la cuenta.
            if (invitation.courseIds.length > 0) {
                const courses = await tx.course.findMany({ where: { id: { in: invitation.courseIds } }, select: { id: true } });
                await tx.courseCollaborator.createMany({
                    data: courses.map((c) => ({ courseId: c.id, userId: created.id })),
                    skipDuplicates: true,
                });
            }
            return created;
        });
        await logActivity({
            userId: user.id,
            action: "auth.account_created",
            ip: requestIp(request.headers),
            details: { role: user.role, courses: invitation.courseIds.length },
        });

        const response = NextResponse.json({ success: true, redirectTo: "/inicio" });
        response.cookies.set(SESSION_COOKIE_NAME, await buildSessionCookie(user.id, user.role, user.name), {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
            path: "/",
            maxAge: SESSION_MAX_AGE_SECONDS,
        });
        return response;
    } catch (e) {
        if (e instanceof InvitationGone) {
            return NextResponse.json({ success: false, error: "Esta invitación ya no está disponible." }, { status: 410 });
        }
        if (e instanceof AccountExists) {
            return NextResponse.json(
                { success: false, error: "Ya existe una cuenta con este correo. Inicia sesión o pide ayuda al administrador." },
                { status: 409 },
            );
        }
        console.error("[invitations/accept]", e);
        return NextResponse.json({ success: false, error: "Error del servidor" }, { status: 500 });
    }
}

class InvitationGone extends Error {}
class AccountExists extends Error {}
