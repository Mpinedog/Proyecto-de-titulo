import { after, NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { healJob, kickJob } from "@/lib/gradingJobs";
import { parseMonitorHours, STUCK_JOB_MS, summarizeGradingHealth } from "@/lib/gradingHealth";

// 28-nov-2026: chequeo de la corrección para el monitor (ver src/lib/gradingHealth.ts
// y .github/workflows/monitor.yml). Protegido con CRON_SECRET, igual que /api/health.
// Además reanuda los lotes que quedaron cortados: antes solo se reanudaban si
// alguien abría la página de la evaluación.
//
//   GET /api/health/grading?hours=3   →  200 si no hubo fallas, 503 si las hubo.

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
        return NextResponse.json({ ok: false }, { status: 401 });
    }
    const hours = parseMonitorHours(request.nextUrl.searchParams.get("hours"));
    const since = new Date(Date.now() - hours * 3600_000);

    try {
        // Lotes en curso: reanudar los cortados y contar los trabados.
        const running = await prisma.gradingJob.findMany({ where: { status: "running" }, select: { id: true } });
        let resumedJobs = 0;
        let stuckJobs = 0;
        const origin = request.nextUrl.origin;
        for (const { id } of running) {
            const chains = await healJob(id);
            if (chains > 0) {
                resumedJobs += 1;
                after(() => Promise.all(Array.from({ length: chains }, () => kickJob(origin, id))));
                continue;
            }
            const job = await prisma.gradingJob.findUnique({ where: { id }, select: { status: true, updatedAt: true } });
            if (job?.status === "running" && Date.now() - job.updatedAt.getTime() > STUCK_JOB_MS) stuckJobs += 1;
        }

        const [traceFailures, failedItems] = await Promise.all([
            prisma.evaluationTrace.findMany({
                where: {
                    createdAt: { gte: since },
                    status: { not: "ok" },
                    assessmentId: { not: null },
                    agentRole: { in: ["Grader", "Pauta", "Ingesta"] },
                },
                select: { agentRole: true, errorMessage: true },
            }),
            prisma.gradingJobItem.count({ where: { status: "error", finishedAt: { gte: since } } }),
        ]);

        const health = summarizeGradingHealth({ hours, traceFailures, failedItems, stuckJobs, resumedJobs });
        if (!health.ok) console.error("[health/grading]", health.problems.join("; "));
        return NextResponse.json(health, { status: health.ok ? 200 : 503 });
    } catch (e) {
        console.error("[health/grading] no se pudo revisar", e);
        return NextResponse.json({ ok: false, problems: ["la base no respondió"] }, { status: 503 });
    }
}
