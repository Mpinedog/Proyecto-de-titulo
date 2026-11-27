import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

// 27-nov-2026: registro de actividad de los usuarios (tabla activity_events).
// Cada ruta que cambia algo importante llama a logActivity() después de
// lograrlo; getSession() registra además el último acceso y una «entrada»
// cuando la cuenta vuelve tras un rato sin actividad. Lo ve el ADMIN en
// Administración → Actividad. Nunca hace fallar la acción que registra.
// No se guardan nombres de alumnos: solo ids y conteos.

export const ACTIVITY_ACTIONS = {
    // Acceso
    "auth.login": { label: "Inició sesión", group: "acceso" },
    "auth.login_failed": { label: "Intento de inicio de sesión fallido", group: "acceso" },
    "auth.logout": { label: "Cerró sesión", group: "acceso" },
    "auth.account_created": { label: "Creó su cuenta con la invitación", group: "acceso" },
    "auth.password_changed": { label: "Cambió su contraseña", group: "acceso" },
    "session.visit": { label: "Entró a Mateo", group: "acceso" },
    // Cursos
    "course.created": { label: "Creó un curso", group: "cursos" },
    "course.updated": { label: "Editó un curso", group: "cursos" },
    "course.deleted": { label: "Borró un curso", group: "cursos" },
    "course.access_granted": { label: "Dio acceso a un curso", group: "cursos" },
    "course.access_removed": { label: "Quitó el acceso a un curso", group: "cursos" },
    "course.students_enrolled": { label: "Matriculó alumnos", group: "cursos" },
    "course.student_removed": { label: "Quitó un alumno del curso", group: "cursos" },
    // Evaluaciones
    "assessment.created": { label: "Creó una evaluación", group: "evaluaciones" },
    "assessment.updated": { label: "Editó una evaluación", group: "evaluaciones" },
    "assessment.deleted": { label: "Borró una evaluación", group: "evaluaciones" },
    "assessment.pauta_read": { label: "Subió y leyó la pauta con IA", group: "evaluaciones" },
    "assessment.rubric_saved": { label: "Guardó las preguntas de la pauta", group: "evaluaciones" },
    "submissions.uploaded": { label: "Ingresó exámenes", group: "evaluaciones" },
    "export.excel": { label: "Exportó las notas a Excel", group: "evaluaciones" },
    // Corrección
    "grading.ai": { label: "Corrigió una prueba con IA", group: "correccion" },
    "grading.ai_failed": { label: "Corrección con IA fallida", group: "correccion" },
    "grading.batch_started": { label: "Mandó a corregir un lote con IA", group: "correccion" },
    "grading.reviewed": { label: "Revisó una corrección", group: "correccion" },
    "grading.published": { label: "Publicó una nota", group: "correccion" },
    "grading.scores_edited": { label: "Editó puntajes", group: "correccion" },
    "transcription.edited": { label: "Editó una transcripción", group: "correccion" },
    "transcription.redone": { label: "Volvió a transcribir una prueba", group: "correccion" },
    // Administración
    "admin.invitation_created": { label: "Invitó a una persona", group: "admin" },
    "admin.invitation_revoked": { label: "Anuló una invitación", group: "admin" },
    "admin.user_updated": { label: "Editó un usuario", group: "admin" },
    "admin.user_deleted": { label: "Eliminó un usuario", group: "admin" },
    "admin.limits_updated": { label: "Cambió los límites de un profesor", group: "admin" },
    "admin.routing_updated": { label: "Cambió la tabla de ruteo", group: "admin" },
    "admin.impersonation_started": { label: "Empezó a ver la app como un profesor", group: "admin" },
    "admin.impersonation_ended": { label: "Dejó de ver la app como un profesor", group: "admin" },
} as const;

export type ActivityAction = keyof typeof ACTIVITY_ACTIONS;
export type ActivityGroup = (typeof ACTIVITY_ACTIONS)[ActivityAction]["group"];

export const ACTIVITY_GROUP_LABELS: Record<ActivityGroup, string> = {
    acceso: "Acceso",
    cursos: "Cursos",
    evaluaciones: "Evaluaciones",
    correccion: "Corrección",
    admin: "Administración",
};

/** Acciones que la página puede informar sola (ocurren en el navegador, p. ej. el Excel). */
export const CLIENT_REPORTED_ACTIONS: ActivityAction[] = ["export.excel"];

export function isActivityAction(value: unknown): value is ActivityAction {
    return typeof value === "string" && Object.prototype.hasOwnProperty.call(ACTIVITY_ACTIONS, value);
}

export function activityLabel(action: string): string {
    return isActivityAction(action) ? ACTIVITY_ACTIONS[action].label : action;
}

export type ActivityInput = {
    userId: string | null;
    action: ActivityAction;
    email?: string | null;
    courseId?: string | null;
    assessmentId?: string | null;
    submissionId?: string | null;
    details?: Prisma.InputJsonValue;
    ip?: string | null;
};

/** Registra una acción. Si falla, solo lo deja en el log del servidor. */
export async function logActivity(input: ActivityInput): Promise<void> {
    try {
        await prisma.activityEvent.create({
            data: {
                userId: input.userId,
                action: input.action,
                email: input.email ?? null,
                courseId: input.courseId ?? null,
                assessmentId: input.assessmentId ?? null,
                submissionId: input.submissionId ?? null,
                details: input.details,
                ip: input.ip ?? null,
            },
        });
    } catch (e) {
        console.error("[activity] no se pudo registrar", input.action, e);
    }
}

/** IP del cliente según los encabezados de Vercel. */
export function requestIp(headers: Headers): string | null {
    return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || null;
}

// ── Último acceso y entradas ────────────────────────────────────────────────

export const LAST_SEEN_STEP_MS = 5 * 60_000; // como mucho una escritura cada 5 min
export const VISIT_GAP_MS = 30 * 60_000; // 30 min sin actividad = nueva entrada

/**
 * Qué hacer con una request de una cuenta que vio la app por última vez en
 * `lastSeenAt`: actualizar el último acceso y, si volvió tras un rato, contar
 * una entrada. Lógica pura (se prueba en activity.test.ts).
 */
export function presenceUpdate(lastSeenAt: Date | null, now: Date): { touch: boolean; visit: boolean } {
    if (!lastSeenAt) return { touch: true, visit: true };
    const gap = now.getTime() - lastSeenAt.getTime();
    return { touch: gap >= LAST_SEEN_STEP_MS, visit: gap >= VISIT_GAP_MS };
}

/** Actualiza el último acceso (y registra la entrada) si corresponde. */
export async function recordPresence(userId: string, lastSeenAt: Date | null): Promise<void> {
    const now = new Date();
    const { touch, visit } = presenceUpdate(lastSeenAt, now);
    if (!touch) return;
    try {
        // Condicional: si dos requests llegan juntas, solo una cuenta la entrada.
        const updated = await prisma.user.updateMany({
            where: { id: userId, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: new Date(now.getTime() - LAST_SEEN_STEP_MS) } }] },
            data: { lastSeenAt: now },
        });
        if (updated.count === 1 && visit) await logActivity({ userId, action: "session.visit" });
    } catch (e) {
        console.error("[activity] no se pudo actualizar el último acceso", e);
    }
}
