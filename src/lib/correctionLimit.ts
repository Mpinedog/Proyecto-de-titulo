import { prisma } from "./prisma";
import { isDevStage } from "./stage";

export async function checkCorrectionLimit(professorId: string): Promise<{
    allowed: boolean;
    used: number;
    limit: number | null;
    remaining: number | null;
    maxTokensPerCorrection: number | null;
}> {
    // 10-sep-2026: STAGE=dev — sin límite de correcciones IA ni de tokens
    // por corrección, sin importar el rol de quien esté corrigiendo.
    if (isDevStage()) {
        return { allowed: true, used: 0, limit: null, remaining: null, maxTokensPerCorrection: null };
    }

    const professor = await prisma.user.findUnique({
        where: { id: professorId },
        select: { correctionLimit: true, maxTokensPerCorrection: true },
    });

    const maxTokensPerCorrection = professor?.maxTokensPerCorrection ?? null;

    if (!professor || professor.correctionLimit === null) {
        return { allowed: true, used: 0, limit: null, remaining: null, maxTokensPerCorrection };
    }

    // 26-sep-2026: cuenta cada corrección con IA que se completó (registro de
    // ejecuciones, ver src/lib/llmRun.ts). Antes contaba entregas con
    // corrección, así que recalificar la misma entrega no gastaba cupo.
    // 27-sep-2026: por EvaluationTrace.professorId, así borrar una evaluación
    // no devuelve cupo.
    const used = await prisma.evaluationTrace.count({
        where: { agentRole: "Grader", status: "ok", professorId },
    });

    const limit = professor.correctionLimit;
    return {
        allowed: used < limit,
        used,
        limit,
        remaining: Math.max(0, limit - used),
        maxTokensPerCorrection,
    };
}
