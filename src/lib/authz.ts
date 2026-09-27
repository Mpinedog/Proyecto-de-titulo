import { NextResponse } from "next/server";
import { prisma } from "./prisma";
import { getSession, type SessionUser } from "./auth";

// 26-sep-2026: autorización por recurso. Antes casi todas las rutas de la API
// solo verificaban el rol ("no es STUDENT"), así que cualquier profesor podía
// leer, editar, publicar notas o borrar cursos de otro profesor, y
// GET /api/submissions/[id] ni siquiera pedía sesión. Regla: un profesor solo
// opera sobre los cursos que dicta (Course.professorId); el ADMIN, sobre todo.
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

/** Filtro de Prisma para limitar consultas a los cursos del profesor (el ADMIN ve todo). */
export function ownCoursesWhere(session: SessionUser): { professorId?: string } {
    return isAdmin(session) ? {} : { professorId: session.id };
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
    const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true, professorId: true } });
    if (!course) return deny(404, "Curso no encontrado");
    if (!isAdmin(staff.session) && course.professorId !== staff.session.id) return deny(403, "No autorizado");
    return { ok: true as const, session: staff.session, course };
}

export async function requireAssessmentAccess(assessmentId: string) {
    const staff = await requireStaff();
    if (!staff.ok) return staff;
    const assessment = await prisma.assessment.findUnique({
        where: { id: assessmentId },
        select: { id: true, courseId: true, course: { select: { professorId: true } } },
    });
    if (!assessment) return deny(404, "Evaluación no encontrada");
    if (!isAdmin(staff.session) && assessment.course.professorId !== staff.session.id) return deny(403, "No autorizado");
    return { ok: true as const, session: staff.session, assessment };
}

export async function requireSubmissionAccess(submissionId: string) {
    const staff = await requireStaff();
    if (!staff.ok) return staff;
    const submission = await prisma.submission.findUnique({
        where: { id: submissionId },
        select: { id: true, assessmentId: true, assessment: { select: { course: { select: { professorId: true } } } } },
    });
    if (!submission) return deny(404, "Entrega no encontrada");
    if (!isAdmin(staff.session) && submission.assessment.course.professorId !== staff.session.id) {
        return deny(403, "No autorizado");
    }
    return { ok: true as const, session: staff.session, submission };
}
