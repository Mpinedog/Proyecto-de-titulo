import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getSession, type SessionUser } from "./auth";

// 26-sep-2026: autorización por recurso. Antes casi todas las rutas de la API
// solo verificaban el rol ("no es STUDENT"), así que cualquier profesor podía
// leer, editar, publicar notas o borrar cursos de otro profesor, y
// GET /api/submissions/[id] ni siquiera pedía sesión. Regla: un profesor solo
// opera sobre los cursos que dicta (Course.professorId); el ADMIN, sobre todo.
// 25-nov-2026: también sobre los cursos a los que le dieron acceso
// (CourseCollaborator). Borrar el curso y decidir quién tiene acceso queda
// para el ADMIN y el profesor a cargo (requireCourseManage).
//
// Uso en una ruta:
//   const auth = await requireAssessmentAccess(id);
//   if (!auth.ok) return auth.response;
//   auth.session / auth.assessment ...

type Denied = { ok: false; response: NextResponse };

function deny(status: 401 | 403 | 404, error: string): Denied {
    return { ok: false, response: NextResponse.json({ success: false, error }, { status }) };
}

export function isAdmin(session: SessionUser): boolean {
    return session.role === "ADMIN";
}

export type CourseAccess = "admin" | "owner" | "collaborator";

/**
 * Qué acceso tiene la sesión a un curso: ADMIN, profesor a cargo, profesor con
 * acceso, o ninguno (null). `collaboratorIds` son los userId con acceso.
 */
export function courseAccess(
    session: Pick<SessionUser, "id" | "role">,
    course: { professorId: string; collaboratorIds: string[] },
): CourseAccess | null {
    if (session.role === "ADMIN") return "admin";
    if (session.role !== "PROFESSOR") return null;
    if (course.professorId === session.id) return "owner";
    if (course.collaboratorIds.includes(session.id)) return "collaborator";
    return null;
}

/** Filtro de Prisma para limitar consultas a los cursos del profesor (el ADMIN ve todo). */
export function ownCoursesWhere(session: SessionUser): Prisma.CourseWhereInput {
    if (isAdmin(session)) return {};
    return { OR: [{ professorId: session.id }, { collaborators: { some: { userId: session.id } } }] };
}

/** Select de Prisma con lo que necesita courseAccess(): el dueño y si la sesión tiene acceso. */
function courseAccessSelect(session: SessionUser) {
    return { professorId: true, collaborators: { where: { userId: session.id }, select: { userId: true } } } as const;
}

function accessOf(session: SessionUser, course: { professorId: string; collaborators: Array<{ userId: string }> }) {
    return courseAccess(session, { professorId: course.professorId, collaboratorIds: course.collaborators.map((c) => c.userId) });
}

/** Sesión de profesor o ADMIN. */
export async function requireStaff(): Promise<{ ok: true; session: SessionUser } | Denied> {
    const session = await getSession();
    if (!session) return deny(401, "No autorizado");
    if (session.role !== "PROFESSOR" && session.role !== "ADMIN") return deny(403, "No autorizado");
    return { ok: true, session };
}

export async function requireCourseAccess(courseId: string) {
    const staff = await requireStaff();
    if (!staff.ok) return staff;
    const found = await prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true, ...courseAccessSelect(staff.session) },
    });
    if (!found) return deny(404, "Curso no encontrado");
    const access = accessOf(staff.session, found);
    if (!access) return deny(403, "No autorizado");
    return { ok: true as const, session: staff.session, course: { id: found.id, professorId: found.professorId }, access };
}

/** ADMIN o profesor a cargo: borrar el curso y decidir quién tiene acceso. */
export async function requireCourseManage(courseId: string) {
    const auth = await requireCourseAccess(courseId);
    if (!auth.ok) return auth;
    if (auth.access === "collaborator") {
        return deny(403, "Solo el profesor a cargo del curso o un administrador pueden hacer esto.");
    }
    return auth;
}

export async function requireAssessmentAccess(assessmentId: string) {
    const staff = await requireStaff();
    if (!staff.ok) return staff;
    const assessment = await prisma.assessment.findUnique({
        where: { id: assessmentId },
        select: { id: true, courseId: true, course: { select: courseAccessSelect(staff.session) } },
    });
    if (!assessment) return deny(404, "Evaluación no encontrada");
    if (!accessOf(staff.session, assessment.course)) return deny(403, "No autorizado");
    return { ok: true as const, session: staff.session, assessment };
}

export async function requireSubmissionAccess(submissionId: string) {
    const staff = await requireStaff();
    if (!staff.ok) return staff;
    const submission = await prisma.submission.findUnique({
        where: { id: submissionId },
        select: { id: true, assessmentId: true, assessment: { select: { course: { select: courseAccessSelect(staff.session) } } } },
    });
    if (!submission) return deny(404, "Entrega no encontrada");
    if (!accessOf(staff.session, submission.assessment.course)) return deny(403, "No autorizado");
    return { ok: true as const, session: staff.session, submission };
}
