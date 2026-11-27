import { after, NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { requireAssessmentAccess } from "@/lib/authz";
import { checkCorrectionLimit } from "@/lib/correctionLimit";
import { DEFAULT_PASSING_PCT } from "@/lib/grading";
import { isGradableFileUrl } from "@/lib/studentImage";
import { cancelJob, enqueueSubmissions, healJob, JOB_CHAINS, jobSnapshot, kickJob } from "@/lib/gradingJobs";

// 27-nov-2026: corrección por lotes en el servidor (ver src/lib/gradingJobs.ts).
// GET    → último trabajo de la evaluación con su progreso (y reanuda una
//          cadena cortada si hace falta).
// POST   { mode: "pending" | "all" } o { submissionIds } → encola entregas.
// DELETE → detiene el trabajo en curso (la entrega que se está corrigiendo termina).

type Ctx = { params: Promise<{ id: string }> };

async function latestJobId(assessmentId: string) {
    const job = await prisma.gradingJob.findFirst({
        where: { assessmentId },
        orderBy: { createdAt: "desc" },
        select: { id: true },
    });
    return job?.id ?? null;
}

export async function GET(request: NextRequest, context: Ctx) {
    const { id } = await context.params;
    const auth = await requireAssessmentAccess(id);
    if (!auth.ok) return auth.response;

    const jobId = await latestJobId(id);
    if (!jobId) return NextResponse.json({ success: true, job: null });

    const chains = await healJob(jobId);
    if (chains > 0) {
        const origin = request.nextUrl.origin;
        after(() => Promise.all(Array.from({ length: chains }, () => kickJob(origin, jobId))));
    }
    return NextResponse.json({ success: true, job: await jobSnapshot(jobId) });
}

export async function POST(request: NextRequest, context: Ctx) {
    const { id } = await context.params;
    const auth = await requireAssessmentAccess(id);
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => null) as {
        mode?: unknown;
        submissionIds?: unknown;
        passingPercentage?: unknown;
    } | null;

    const assessment = await prisma.assessment.findUnique({
        where: { id },
        select: {
            rubricFileUrl: true,
            aiPassingPct: true,
            course: { select: { professorId: true } },
            _count: { select: { rubricCriteria: true } },
            submissions: {
                select: { id: true, fileUrl: true, grading: { select: { status: true } } },
            },
        },
    });
    if (!assessment) return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
    if (!assessment.rubricFileUrl) {
        return NextResponse.json({ success: false, error: "Sube la pauta de corrección antes de calificar con IA." }, { status: 400 });
    }
    if (assessment._count.rubricCriteria === 0) {
        return NextResponse.json(
            { success: false, error: "La evaluación no tiene preguntas con puntaje. Vuelve a leer la pauta o defínelas en la pestaña Rúbrica." },
            { status: 400 },
        );
    }

    const limit = await checkCorrectionLimit(assessment.course.professorId);
    if (auth.session.role !== "ADMIN" && !limit.allowed) {
        return NextResponse.json(
            { success: false, error: `Límite de correcciones IA alcanzado (${limit.used}/${limit.limit}). Contacta al administrador para ampliar el límite.` },
            { status: 429 },
        );
    }

    const gradable = assessment.submissions.filter((s) => isGradableFileUrl(s.fileUrl));
    let targets: string[];
    if (Array.isArray(body?.submissionIds)) {
        const wanted = new Set(body.submissionIds.filter((x): x is string => typeof x === "string"));
        targets = gradable.filter((s) => wanted.has(s.id)).map((s) => s.id);
    } else if (body?.mode === "all") {
        targets = gradable.map((s) => s.id);
    } else {
        targets = gradable.filter((s) => !s.grading || s.grading.status === "PENDING").map((s) => s.id);
    }
    if (targets.length === 0) {
        return NextResponse.json({ success: false, error: "No hay entregas con un archivo calificable (imagen o PDF) para corregir." }, { status: 400 });
    }

    const pct = Number(body?.passingPercentage ?? assessment.aiPassingPct ?? DEFAULT_PASSING_PCT);
    const { jobId, added } = await enqueueSubmissions({
        assessmentId: id,
        submissionIds: targets,
        passingPercentage: Number.isFinite(pct) ? pct : DEFAULT_PASSING_PCT,
        createdById: auth.session.impersonatedBy?.id ?? auth.session.id,
    });

    // Si el trabajo no tiene ninguna entrega corriendo, se lanzan las cadenas.
    // Si ya tiene, esas cadenas toman las nuevas solas.
    const running = await prisma.gradingJobItem.count({ where: { jobId, status: "running" } });
    if (running === 0 && added > 0) {
        const origin = request.nextUrl.origin;
        const chains = Math.min(JOB_CHAINS, added);
        after(() => Promise.all(Array.from({ length: chains }, () => kickJob(origin, jobId))));
    }
    if (added > 0) {
        await logActivity({
            userId: auth.session.impersonatedBy?.id ?? auth.session.id,
            action: "grading.batch_started",
            courseId: auth.assessment.courseId,
            assessmentId: id,
            details: { count: added, jobId },
        });
    }
    console.info(`[gradingJobs] ${auth.session.id} encoló ${added} entrega(s) en ${jobId} (evaluación ${id})`);
    return NextResponse.json({ success: true, added, job: await jobSnapshot(jobId) });
}

export async function DELETE(_request: NextRequest, context: Ctx) {
    const { id } = await context.params;
    const auth = await requireAssessmentAccess(id);
    if (!auth.ok) return auth.response;

    const job = await prisma.gradingJob.findFirst({ where: { assessmentId: id, status: "running" }, select: { id: true } });
    if (!job) return NextResponse.json({ success: false, error: "No hay una corrección en curso." }, { status: 404 });
    await cancelJob(job.id);
    return NextResponse.json({ success: true, job: await jobSnapshot(job.id) });
}
