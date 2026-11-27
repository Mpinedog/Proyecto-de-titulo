import { prisma } from "./prisma";
import { checkCorrectionLimit } from "./correctionLimit";
import { GradingError, prepareGrading, runGrading, saveGrading } from "./gradingService";
import { classifyProviderError } from "./llmRetry";
import { describeProviderError } from "./pautaStructure";
import { jobKey } from "./gradingJobKey";
import { logActivity } from "./activity";

export { isValidJobKey } from "./gradingJobKey";

// 27-nov-2026: corrección por lotes en el servidor. "Calificar todo" (y el
// ingreso de exámenes) crea un GradingJob con una fila por entrega; el
// servidor corrige una entrega por llamada a /api/grading-jobs/[id]/process y,
// al terminar, se vuelve a llamar para la siguiente. Así la página se puede
// cerrar. Corren JOB_CHAINS cadenas en paralelo. Si una cadena se corta (la
// función murió), quien mire el progreso la reanuda (healJob); una entrega que
// quedó "corriendo" más de STALE_MS vuelve a la cola una vez y después queda
// en error.

export const JOB_CHAINS = 2;
const STALE_MS = 330_000; // tope de la función (300 s) + margen
const IDLE_KICK_MS = 45_000; // sin actividad con entregas en cola → reanudar
const MAX_ATTEMPTS = 2;

export type JobItemStatus = "pending" | "running" | "done" | "error" | "cancelled";

export type JobSnapshot = {
    id: string;
    status: string;
    stopReason: string | null;
    createdAt: Date;
    finishedAt: Date | null;
    total: number;
    counts: Record<JobItemStatus, number>;
    running: string[]; // submissionIds en curso
    errors: Array<{ submissionId: string; studentName: string; error: string }>;
};

// ── Encadenar llamadas ──────────────────────────────────────────────────────

/** Pide al servidor que corrija la siguiente entrega del trabajo (no espera la corrección). */
export async function kickJob(origin: string, jobId: string): Promise<void> {
    try {
        await fetch(`${origin}/api/grading-jobs/${jobId}/process`, {
            method: "POST",
            headers: { "x-grading-job-key": jobKey(jobId) },
            cache: "no-store",
        });
    } catch (e) {
        // Si falla, healJob la reanuda cuando alguien mire el progreso.
        console.error("[gradingJobs] no se pudo encadenar", jobId, e);
    }
}

// ── Crear o ampliar un trabajo ──────────────────────────────────────────────

export async function activeJob(assessmentId: string) {
    return prisma.gradingJob.findFirst({
        where: { assessmentId, status: "running" },
        orderBy: { createdAt: "desc" },
    });
}

/**
 * Encola entregas. Si la evaluación ya tiene un trabajo en curso, las agrega a
 * ese trabajo (sin repetir las que ya están en cola o corriendo).
 */
export async function enqueueSubmissions(params: {
    assessmentId: string;
    submissionIds: string[];
    passingPercentage: number;
    createdById: string;
}): Promise<{ jobId: string; added: number }> {
    const { assessmentId, submissionIds, passingPercentage, createdById } = params;
    return prisma.$transaction(async (tx) => {
        let job = await tx.gradingJob.findFirst({ where: { assessmentId, status: "running" }, orderBy: { createdAt: "desc" } });
        if (!job) {
            job = await tx.gradingJob.create({ data: { assessmentId, createdById, passingPercentage } });
        }
        const existing = await tx.gradingJobItem.findMany({
            where: { jobId: job.id },
            select: { submissionId: true, status: true, position: true },
        });
        const queued = new Set(existing.filter((i) => i.status === "pending" || i.status === "running").map((i) => i.submissionId));
        let position = existing.reduce((max, i) => Math.max(max, i.position), -1) + 1;
        const fresh = [...new Set(submissionIds)].filter((id) => !queued.has(id));
        if (fresh.length > 0) {
            await tx.gradingJobItem.createMany({
                data: fresh.map((submissionId) => ({ jobId: job.id, submissionId, position: position++ })),
            });
            await tx.gradingJob.update({ where: { id: job.id }, data: { updatedAt: new Date() } });
        }
        return { jobId: job.id, added: fresh.length };
    });
}

export async function cancelJob(jobId: string): Promise<void> {
    await prisma.gradingJobItem.updateMany({
        where: { jobId, status: "pending" },
        data: { status: "cancelled", finishedAt: new Date() },
    });
    await prisma.gradingJob.updateMany({
        where: { id: jobId, status: "running" },
        data: { status: "cancelled", finishedAt: new Date() },
    });
}

// ── Procesar ────────────────────────────────────────────────────────────────

function errorMessage(error: unknown): string {
    if (error instanceof GradingError) return error.message;
    const { kind, retryable } = classifyProviderError(error);
    if (kind !== "otro") {
        return `No se pudo corregir con IA: ${describeProviderError(error)}.${retryable ? " Se reintentó sin éxito." : ""}`;
    }
    return error instanceof Error ? error.message : "Error al evaluar con IA";
}

/** Toma la siguiente entrega en cola (de forma atómica) o null si no queda ninguna. */
async function claimNext(jobId: string) {
    for (let i = 0; i < 5; i++) {
        const next = await prisma.gradingJobItem.findFirst({
            where: { jobId, status: "pending" },
            orderBy: { position: "asc" },
            select: { id: true, submissionId: true, attempts: true },
        });
        if (!next) return null;
        const claimed = await prisma.gradingJobItem.updateMany({
            where: { id: next.id, status: "pending" },
            data: { status: "running", startedAt: new Date(), attempts: { increment: 1 } },
        });
        if (claimed.count === 1) return next;
    }
    return null;
}

async function finishIfDone(jobId: string): Promise<boolean> {
    const open = await prisma.gradingJobItem.count({ where: { jobId, status: { in: ["pending", "running"] } } });
    if (open > 0) return false;
    await prisma.gradingJob.updateMany({
        where: { id: jobId, status: "running" },
        data: { status: "done", finishedAt: new Date() },
    });
    return true;
}

/**
 * Corrige una entrega del trabajo. Devuelve true si quedan entregas en cola
 * (hay que encadenar otra llamada).
 */
export async function processNext(jobId: string): Promise<boolean> {
    const job = await prisma.gradingJob.findUnique({
        where: { id: jobId },
        select: {
            id: true,
            status: true,
            assessmentId: true,
            createdById: true,
            passingPercentage: true,
            assessment: { select: { courseId: true, course: { select: { professorId: true } } } },
        },
    });
    if (!job || job.status !== "running") return false;

    const item = await claimNext(jobId);
    if (!item) {
        await finishIfDone(jobId);
        return false;
    }

    const startedAt = Date.now();
    try {
        // Mismo límite que /api/evaluations/[id]/grade: el ADMIN no lo tiene.
        const creator = job.createdById
            ? await prisma.user.findUnique({ where: { id: job.createdById }, select: { role: true } })
            : null;
        const limit = await checkCorrectionLimit(job.assessment.course.professorId);
        if (creator?.role !== "ADMIN" && !limit.allowed) {
            const reason = `Límite de correcciones IA alcanzado (${limit.used}/${limit.limit}). Contacta al administrador para ampliar el límite.`;
            await prisma.gradingJobItem.update({
                where: { id: item.id },
                data: { status: "pending", attempts: { decrement: 1 }, startedAt: null },
            });
            await prisma.gradingJobItem.updateMany({
                where: { jobId, status: "pending" },
                data: { status: "cancelled", error: reason, finishedAt: new Date() },
            });
            await prisma.gradingJob.update({
                where: { id: jobId },
                data: { status: "stopped", stopReason: reason, finishedAt: new Date() },
            });
            return false;
        }

        const prepared = await prepareGrading(job.assessmentId, item.submissionId);
        const result = await runGrading(prepared, {
            passingPercentage: job.passingPercentage,
            maxTokens: limit.maxTokensPerCorrection,
        });
        await saveGrading(prepared, result, Date.now() - startedAt);
        await prisma.gradingJobItem.update({
            where: { id: item.id },
            data: { status: "done", grade: result.nota, error: null, finishedAt: new Date() },
        });
        await logActivity({
            userId: job.createdById,
            action: "grading.ai",
            courseId: job.assessment.courseId,
            assessmentId: job.assessmentId,
            submissionId: item.submissionId,
            details: { grade: result.nota, model: result.modelUsed, via: "lote", jobId, ms: Date.now() - startedAt },
        });
    } catch (error) {
        console.error("[gradingJobs] falló una entrega", jobId, item.submissionId, error);
        await prisma.gradingJobItem.update({
            where: { id: item.id },
            data: { status: "error", error: errorMessage(error), finishedAt: new Date() },
        });
        await logActivity({
            userId: job.createdById,
            action: "grading.ai_failed",
            courseId: job.assessment.courseId,
            assessmentId: job.assessmentId,
            submissionId: item.submissionId,
            details: { error: errorMessage(error).slice(0, 300), via: "lote", jobId },
        });
    }
    await prisma.gradingJob.update({ where: { id: jobId }, data: { updatedAt: new Date() } }).catch(() => null);
    return !(await finishIfDone(jobId));
}

// ── Reanudar cadenas cortadas ───────────────────────────────────────────────

/**
 * Devuelve a la cola (o marca en error) las entregas que quedaron "corriendo"
 * más de lo posible, y dice cuántas cadenas hay que relanzar.
 */
export async function healJob(jobId: string): Promise<number> {
    const job = await prisma.gradingJob.findUnique({ where: { id: jobId }, select: { status: true, updatedAt: true } });
    if (!job || job.status !== "running") return 0;
    const now = Date.now();

    const stale = await prisma.gradingJobItem.findMany({
        where: { jobId, status: "running", startedAt: { lt: new Date(now - STALE_MS) } },
        select: { id: true, attempts: true },
    });
    for (const s of stale) {
        await prisma.gradingJobItem.updateMany({
            where: { id: s.id, status: "running" },
            data: s.attempts >= MAX_ATTEMPTS
                ? { status: "error", error: "La corrección no terminó a tiempo (se intentó dos veces).", finishedAt: new Date() }
                : { status: "pending", startedAt: null },
        });
    }
    if (await finishIfDone(jobId)) return 0;

    const [pending, running] = await Promise.all([
        prisma.gradingJobItem.count({ where: { jobId, status: "pending" } }),
        prisma.gradingJobItem.count({ where: { jobId, status: "running" } }),
    ]);
    if (pending === 0) return 0;
    const idle = now - job.updatedAt.getTime() > IDLE_KICK_MS;
    if (running === 0 && (idle || stale.length > 0)) return Math.min(JOB_CHAINS, pending);
    return 0;
}

// ── Lectura del progreso ────────────────────────────────────────────────────

export async function jobSnapshot(jobId: string): Promise<JobSnapshot | null> {
    const job = await prisma.gradingJob.findUnique({
        where: { id: jobId },
        select: {
            id: true,
            status: true,
            stopReason: true,
            createdAt: true,
            finishedAt: true,
            items: {
                orderBy: { position: "asc" },
                select: {
                    submissionId: true,
                    status: true,
                    error: true,
                    submission: { select: { student: { select: { name: true } } } },
                },
            },
        },
    });
    if (!job) return null;
    const counts: Record<JobItemStatus, number> = { pending: 0, running: 0, done: 0, error: 0, cancelled: 0 };
    for (const i of job.items) counts[i.status as JobItemStatus] = (counts[i.status as JobItemStatus] ?? 0) + 1;
    return {
        id: job.id,
        status: job.status,
        stopReason: job.stopReason,
        createdAt: job.createdAt,
        finishedAt: job.finishedAt,
        total: job.items.length,
        counts,
        running: job.items.filter((i) => i.status === "running").map((i) => i.submissionId),
        errors: job.items
            .filter((i) => i.status === "error")
            .map((i) => ({ submissionId: i.submissionId, studentName: i.submission.student.name, error: i.error ?? "Error" })),
    };
}
