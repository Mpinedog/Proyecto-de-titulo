import { prisma } from "./prisma";

export async function checkCorrectionLimit(professorId: string): Promise<{
    allowed: boolean;
    used: number;
    limit: number | null;
    remaining: number | null;
}> {
    const professor = await prisma.user.findUnique({
        where: { id: professorId },
        select: { correctionLimit: true },
    });

    if (!professor || professor.correctionLimit === null) {
        return { allowed: true, used: 0, limit: null, remaining: null };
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
    };
}
