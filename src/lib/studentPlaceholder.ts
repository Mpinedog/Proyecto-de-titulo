import { randomUUID } from "crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { unusablePassword } from "./password";
import { PLACEHOLDER_EMAIL_DOMAIN, normalizeStudentName, placeholderStudentEmail } from "./studentIdentity";

// 04-nov-2026: alumnos creados desde "Ingresar exámenes" escribiendo su nombre
// a mano (texto libre), sin correo conocido. Igual que los matriculados por el
// profesor, son registros sin acceso (contraseña inutilizable, rol STUDENT):
// no es otro camino para crear cuentas con acceso (esas solo nacen de una
// invitación). Quedan matriculados en el curso, así que la tabla de resultados,
// el libro de notas y el Excel los tratan como a cualquier alumno.

type Tx = Prisma.TransactionClient;

/** Crea el alumno sin correo y lo matricula en el curso. Devuelve su id. */
export async function createPlaceholderStudent(tx: Tx, courseId: string, name: string): Promise<string> {
    const user = await tx.user.create({
        data: {
            name,
            email: placeholderStudentEmail(randomUUID()),
            role: "STUDENT",
            password: unusablePassword(),
        },
        select: { id: true },
    });
    await tx.enrollment.create({ data: { studentId: user.id, courseId } });
    return user.id;
}

/**
 * El alumno sin correo matriculado en el curso con ese nombre, si hay uno solo.
 * Al matricular después a la persona con su correo real, se completa este
 * registro (y conserva sus entregas) en vez de crear un alumno duplicado. Con
 * dos o más del mismo nombre no se adivina: se devuelve null.
 */
export async function findPlaceholderInCourse(courseId: string, name: string): Promise<{ id: string } | null> {
    const key = normalizeStudentName(name);
    const candidates = await prisma.enrollment.findMany({
        where: { courseId, student: { email: { endsWith: PLACEHOLDER_EMAIL_DOMAIN } } },
        select: { student: { select: { id: true, name: true } } },
    });
    const matches = candidates.filter((e) => normalizeStudentName(e.student.name) === key);
    return matches.length === 1 ? { id: matches[0].student.id } : null;
}
