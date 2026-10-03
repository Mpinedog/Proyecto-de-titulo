import { prisma } from "./prisma";

// 27-sep-2026: tiempos de corrección con IA, a partir del registro de
// ejecuciones (EvaluationTrace del Grader que terminaron bien). Sirven para
// mostrar cuánto tarda corregir una prueba y un curso, y para estimar el
// tiempo de "Calificar todo" antes de lanzarlo.

export interface CorrectionTiming {
    // Correcciones con IA que terminaron bien.
    count: number;
    avgMs: number | null;
    totalMs: number;
}

// Si todavía no hay correcciones en ninguna parte, se estima con este valor
// (una prueba escaneada de 4 páginas tardó 56,5 s en la demostración del hito).
const DEFAULT_AVG_MS = 60_000;

const graderOk = { agentRole: "Grader", status: "ok", executionTimeMs: { gt: 0 } } as const;

function toTiming(agg: { _count: { _all: number }; _avg: { executionTimeMs: number | null }; _sum: { executionTimeMs: number | null } }): CorrectionTiming {
    return {
        count: agg._count._all,
        avgMs: agg._avg.executionTimeMs != null ? Math.round(agg._avg.executionTimeMs) : null,
        totalMs: agg._sum.executionTimeMs ?? 0,
    };
}

/** Tiempos de una evaluación, más el promedio con que conviene estimar el próximo lote. */
export async function assessmentTiming(assessmentId: string): Promise<CorrectionTiming & { estimateAvgMs: number; estimateSource: "evaluacion" | "general" | "referencia" }> {
    const [own, all] = await Promise.all([
        prisma.evaluationTrace.aggregate({ where: { ...graderOk, assessmentId }, _count: { _all: true }, _avg: { executionTimeMs: true }, _sum: { executionTimeMs: true } }),
        prisma.evaluationTrace.aggregate({ where: graderOk, _avg: { executionTimeMs: true } }),
    ]);
    const timing = toTiming(own);
    // La propia evaluación es la mejor referencia (mismo largo de pauta y de
    // examen); si todavía no tiene correcciones, el promedio de todas.
    if (timing.avgMs != null) return { ...timing, estimateAvgMs: timing.avgMs, estimateSource: "evaluacion" };
    if (all._avg.executionTimeMs != null) return { ...timing, estimateAvgMs: Math.round(all._avg.executionTimeMs), estimateSource: "general" };
    return { ...timing, estimateAvgMs: DEFAULT_AVG_MS, estimateSource: "referencia" };
}

/** Tiempos por evaluación de un curso y el total del curso. */
export async function courseTiming(assessmentIds: string[]): Promise<{ byAssessment: Record<string, CorrectionTiming>; total: CorrectionTiming }> {
    if (assessmentIds.length === 0) return { byAssessment: {}, total: { count: 0, avgMs: null, totalMs: 0 } };
    const rows = await prisma.evaluationTrace.groupBy({
        by: ["assessmentId"],
        where: { ...graderOk, assessmentId: { in: assessmentIds } },
        _count: { _all: true },
        _avg: { executionTimeMs: true },
        _sum: { executionTimeMs: true },
    });
    const byAssessment: Record<string, CorrectionTiming> = {};
    let count = 0;
    let totalMs = 0;
    for (const r of rows) {
        if (!r.assessmentId) continue;
        byAssessment[r.assessmentId] = toTiming(r);
        count += r._count._all;
        totalMs += r._sum.executionTimeMs ?? 0;
    }
    return { byAssessment, total: { count, avgMs: count > 0 ? Math.round(totalMs / count) : null, totalMs } };
}
