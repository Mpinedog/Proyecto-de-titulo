import { prisma } from "./prisma";
import { normalizeEmail } from "./studentIdentity";

// 25-nov-2026: profesor a cargo y profesores con acceso a un curso. Solo una
// cuenta de profesor o ADMIN (creada con una invitación) puede estar a cargo de
// un curso o tener acceso a él; nunca un alumno.

export type StaffUser = { id: string; name: string; email: string; role: "PROFESSOR" | "ADMIN" };

/** Busca la cuenta de profesor o ADMIN por id o por correo; si no sirve, un mensaje para mostrar. */
export async function findStaffUser(ref: { userId?: unknown; email?: unknown }): Promise<StaffUser | { error: string }> {
    const userId = typeof ref.userId === "string" ? ref.userId.trim() : "";
    const email = typeof ref.email === "string" ? normalizeEmail(ref.email) : "";
    if (!userId && !email) return { error: "Indica el profesor (correo o cuenta)." };

    const user = await prisma.user.findFirst({
        where: userId ? { id: userId } : { email },
        select: { id: true, name: true, email: true, role: true },
    });
    if (!user) {
        return {
            error: email
                ? `No hay una cuenta con el correo ${email}. Invítalo primero desde Usuarios y espera a que cree su cuenta.`
                : "No se encontró esa cuenta.",
        };
    }
    if (user.role !== "PROFESSOR" && user.role !== "ADMIN") {
        return { error: `${user.name} no tiene una cuenta de profesor.` };
    }
    return user as StaffUser;
}

/** Profesor a cargo y profesores con acceso de un curso, para la pantalla del curso. */
export async function courseStaff(courseId: string) {
    const course = await prisma.course.findUnique({
        where: { id: courseId },
        select: {
            professor: { select: { id: true, name: true, email: true } },
            collaborators: {
                select: { createdAt: true, user: { select: { id: true, name: true, email: true } } },
                orderBy: { user: { name: "asc" } },
            },
        },
    });
    if (!course) return null;
    const pending = await prisma.invitation.findMany({
        where: { ...pendingInvitationWhere(), courseIds: { has: courseId } },
        select: { id: true, email: true, name: true, expiresAt: true },
        orderBy: { email: "asc" },
    });
    return {
        professor: course.professor,
        collaborators: course.collaborators.map((c) => ({ ...c.user, since: c.createdAt })),
        pending,
    };
}

/** Invitaciones que todavía se pueden aceptar. */
export function pendingInvitationWhere() {
    return { acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } };
}

/**
 * 26-nov-2026: dar acceso a un curso a alguien invitado que aún no crea su
 * cuenta. El curso queda en su invitación pendiente y, al aceptarla, pasa a
 * ser profesor con acceso (ver /api/invitations/[token]). null si no hay
 * invitación pendiente para ese correo.
 */
export async function addCourseToPendingInvitation(email: unknown, courseId: string) {
    const normalized = typeof email === "string" ? normalizeEmail(email) : "";
    if (!normalized) return null;
    const invitation = await prisma.invitation.findFirst({
        where: { email: normalized, ...pendingInvitationWhere(), role: { in: ["PROFESSOR", "ADMIN"] } },
        orderBy: { createdAt: "desc" },
        select: { id: true, courseIds: true },
    });
    if (!invitation) return null;
    if (!invitation.courseIds.includes(courseId)) {
        await prisma.invitation.update({
            where: { id: invitation.id },
            data: { courseIds: { push: courseId } },
        });
    }
    return invitation.id;
}
