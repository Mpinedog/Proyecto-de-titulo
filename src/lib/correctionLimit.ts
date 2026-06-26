import { prisma } from "./prisma";

export async function checkCorrectionLimit(professorId: string): Promise<{
    allowed: boolean;
    used: number;
    limit: number | null;
    remaining: number | null;
    maxTokensPerCorrection: number | null;
}> {
    const professor = await prisma.user.findUnique({
        where: { id: professorId },
        select: { correctionLimit: true, maxTokensPerCorrection: true },
    });

    const maxTokensPerCorrection = professor?.maxTokensPerCorrection ?? null;

    if (!professor || professor.correctionLimit === null) {
        return { allowed: true, used: 0, limit: null, remaining: null, maxTokensPerCorrection };
    }

    const used = await prisma.grading.count({
        where: {
            submission: {
                assessment: { course: { professorId } },
            },
        },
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
