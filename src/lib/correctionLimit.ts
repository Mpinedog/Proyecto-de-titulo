import { prisma } from "./prisma";
import { isDevStage } from "./stage";
import { ensureModelCatalog } from "./bedrockCatalog";
import { evaluateLimits, usageCostUsd } from "./costLimit";
import { pricePeriods } from "./models";

export type CorrectionLimitCheck = {
    allowed: boolean;
    used: number;
    limit: number | null;
    remaining: number | null;
    maxTokensPerCorrection: number | null;
    /** 29-nov-2026: gasto en IA de los cursos del profesor y su tope (ver costLimit.ts). */
    costUsedUsd: number;
    costLimitUsd: number | null;
    /** Mensaje para el profesor si no puede seguir (por correcciones o por costo). */
    message: string | null;
};

/** Gasto estimado en IA (US$) de los cursos a cargo del profesor. */
export async function professorCostUsd(professorId: string): Promise<number> {
    await ensureModelCatalog();
    // El Router no llama a un LLM (su fila guarda el modelo elegido, sin tokens).
    // 13-dic-2026: se suma por tramo de precio (pricePeriods), para que cada
    // llamada se costee con el precio vigente cuando ocurrió.
    const periods = pricePeriods();
    const grouped = await Promise.all(
        periods.map((period) =>
            prisma.evaluationTrace.groupBy({
                by: ["modelUsed"],
                where: {
                    professorId,
                    agentRole: { not: "Router" },
                    createdAt: { ...(period.from ? { gte: period.from } : {}), ...(period.to ? { lt: period.to } : {}) },
                },
                _sum: { promptTokens: true, completionTokens: true, cacheCreationTokens: true, cacheReadTokens: true },
            }),
        ),
    );
    return usageCostUsd(
        grouped.flatMap((rows, i) =>
            rows.map((r) => ({
                modelUsed: r.modelUsed,
                promptTokens: r._sum.promptTokens ?? 0,
                completionTokens: r._sum.completionTokens ?? 0,
                cacheCreationTokens: r._sum.cacheCreationTokens ?? 0,
                cacheReadTokens: r._sum.cacheReadTokens ?? 0,
                createdAt: periods[i].from,
            })),
        ),
    );
}

export async function checkCorrectionLimit(professorId: string): Promise<CorrectionLimitCheck> {
    const open = (maxTokensPerCorrection: number | null): CorrectionLimitCheck => ({
        allowed: true, used: 0, limit: null, remaining: null, maxTokensPerCorrection,
        costUsedUsd: 0, costLimitUsd: null, message: null,
    });

    // 10-sep-2026: STAGE=dev — sin límite de correcciones IA ni de tokens
    // por corrección, sin importar el rol de quien esté corrigiendo.
    if (isDevStage()) return open(null);

    const professor = await prisma.user.findUnique({
        where: { id: professorId },
        select: { correctionLimit: true, maxTokensPerCorrection: true, costLimitUsd: true },
    });

    const maxTokensPerCorrection = professor?.maxTokensPerCorrection ?? null;
    if (!professor || (professor.correctionLimit === null && professor.costLimitUsd === null)) {
        return open(maxTokensPerCorrection);
    }

    // 26-sep-2026: cuenta cada corrección con IA que se completó (registro de
    // ejecuciones, ver src/lib/llmRun.ts). Antes contaba entregas con
    // corrección, así que recalificar la misma entrega no gastaba cupo.
    // 27-sep-2026: por EvaluationTrace.professorId, así borrar una evaluación
    // no devuelve cupo.
    const used = professor.correctionLimit === null
        ? 0
        : await prisma.evaluationTrace.count({ where: { agentRole: "Grader", status: "ok", professorId } });
    const costUsedUsd = professor.costLimitUsd === null ? 0 : await professorCostUsd(professorId);

    const limit = professor.correctionLimit;
    const decision = evaluateLimits({
        correctionsUsed: used,
        correctionLimit: limit,
        costUsedUsd,
        costLimitUsd: professor.costLimitUsd,
    });
    return {
        allowed: decision.allowed,
        used,
        limit,
        remaining: limit === null ? null : Math.max(0, limit - used),
        maxTokensPerCorrection,
        costUsedUsd,
        costLimitUsd: professor.costLimitUsd,
        message: decision.message,
    };
}
