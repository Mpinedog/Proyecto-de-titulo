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
    return {
        professor: course.professor,
        collaborators: course.collaborators.map((c) => ({ ...c.user, since: c.createdAt })),
    };
}
