import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { DEFAULT_PASSING_PCT, percentageToGrade } from "@/lib/grading";
import { requireAssessmentAccess } from "@/lib/authz";

export async function PATCH(
    request: NextRequest,
    context: { params: Promise<{ id: string; submissionId: string }> },
) {
    const { id: assessmentId, submissionId } = await context.params;
    const auth = await requireAssessmentAccess(assessmentId);
    if (!auth.ok) return auth.response;

    try {
        const body = await request.json() as {
            scores: { rubricCriteriaId: string; score: number }[];
            status?: "AI_GRADED" | "HUMAN_AUDITED" | "PUBLISHED";
            feedback?: string;
        };

        const assessment = await prisma.assessment.findUnique({
            where: { id: assessmentId },
            select: { id: true, maxTotalScore: true, aiPassingPct: true },
        });
        if (!assessment) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }

        const submission = await prisma.submission.findFirst({
            where: { id: submissionId, assessmentId },
            include: { grading: { include: { gradingDetails: true } } },
        });
        if (!submission) {
            return NextResponse.json({ success: false, error: "Entrega no encontrada" }, { status: 404 });
        }

        const maxTotal = Number(assessment.maxTotalScore);
        const passingPct = assessment.aiPassingPct ?? DEFAULT_PASSING_PCT;
        const totalScore = body.scores.reduce((s, x) => s + x.score, 0);
        const grade = percentageToGrade(maxTotal > 0 ? (totalScore / maxTotal) * 100 : 0, passingPct);
        const newStatus = body.status ?? (submission.grading?.status === "PUBLISHED" ? "PUBLISHED" : "HUMAN_AUDITED");

        await prisma.$transaction(async (tx) => {
            let grading = submission.grading;

            if (!grading) {
                grading = await tx.grading.create({
                    data: {
                        submissionId,
                        aiTotalScore: totalScore,
                        aiGrade: grade,
                        aiGeneralFeedback: body.feedback ?? "",
                        finalTotalScore: totalScore,
                        finalGrade: grade,
                        finalGeneralFeedback: body.feedback ?? "",
                        confidenceScore: 0,
                        status: newStatus,
                    },
                    include: { gradingDetails: true },
                });
            } else {
                await tx.grading.update({
                    where: { id: grading.id },
                    data: {
                        finalTotalScore: totalScore,
                        finalGrade: grade,
                        ...(body.feedback !== undefined ? { finalGeneralFeedback: body.feedback } : {}),
                        status: newStatus,
                    },
                });
            }

            // Upsert each criterion score
            for (const { rubricCriteriaId, score } of body.scores) {
                const existing = grading.gradingDetails.find(
                    (d) => d.rubricCriteriaId === rubricCriteriaId,
                );
                if (existing) {
                    await tx.gradingDetail.update({
                        where: { id: existing.id },
                        data: { finalScore: score, aiScore: existing.aiScore ?? score },
                    });
                } else {
                    await tx.gradingDetail.create({
                        data: {
                            gradingId: grading.id,
                            rubricCriteriaId,
                            aiScore: score,
                            aiFeedback: "",
                            finalScore: score,
                        },
                    });
                }
            }
        });

        await logActivity({
            userId: auth.session.id,
            action: "grading.scores_edited",
            courseId: auth.assessment.courseId,
            assessmentId,
            submissionId,
            details: { questions: body.scores?.length ?? 0, grade, score: totalScore },
        });
        return NextResponse.json({ success: true, totalScore, grade, status: newStatus });
    } catch (e) {
        console.error(e);
        return NextResponse.json({ success: false, error: "Error al guardar puntajes" }, { status: 500 });
    }
}
