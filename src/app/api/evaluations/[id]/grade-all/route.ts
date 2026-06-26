import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { gradeSubmission } from "@/lib/grader";
import { checkCorrectionLimit } from "@/lib/correctionLimit";

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    try {
        const { id } = await context.params;
        const body = await request.json().catch(() => ({})) as { onlyPending?: boolean; passingPercentage?: number };
        const onlyPending = body?.onlyPending !== false; // default true
        const passingPercentage = Number(body?.passingPercentage ?? 60);

        const assessment = await prisma.assessment.findUnique({
            where: { id },
            include: {
                rubricCriteria: { orderBy: { name: "asc" } },
                course: { select: { name: true, professorId: true } },
            },
        });

        const aiConfig = assessment ? {
            examType: assessment.aiExamType as ("auto" | "math" | "humanities" | "general") | null,
            temperature: assessment.aiTemperature,
            passingPct: assessment.aiPassingPct,
            systemPrompt: assessment.aiSystemPrompt,
            extraContext: assessment.aiExtraContext,
            model: assessment.aiModel,
            maxTokens: null as number | null, // filled after limit check below
        } : null;

        if (!assessment) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }

        if (assessment.rubricCriteria.length === 0) {
            return NextResponse.json(
                { success: false, error: "La evaluación no tiene rúbrica configurada" },
                { status: 400 },
            );
        }

        // Get submissions with OCR text
        const submissions = await prisma.submission.findMany({
            where: {
                assessmentId: id,
                ocrTranscript: { not: null },
                ...(onlyPending
                    ? {
                          OR: [
                              { grading: null },
                              { grading: { status: "PENDING" } },
                          ],
                      }
                    : {}),
            },
            include: { grading: true },
        });

        if (submissions.length === 0) {
            return NextResponse.json({
                success: true,
                message: "No hay entregas pendientes con texto OCR para calificar",
                graded: 0,
                skipped: 0,
                errors: 0,
            });
        }

        const limitCheck = await checkCorrectionLimit(assessment.course.professorId);
        if (!limitCheck.allowed) {
            return NextResponse.json(
                {
                    success: false,
                    error: `Límite de correcciones IA alcanzado (${limitCheck.used}/${limitCheck.limit}). Contacta al administrador para ampliar el límite.`,
                },
                { status: 429 },
            );
        }

        if (aiConfig) aiConfig.maxTokens = limitCheck.maxTokensPerCorrection;

        // Trim batch to remaining slots when a limit exists
        const submissionsToGrade =
            limitCheck.remaining !== null
                ? submissions.slice(0, limitCheck.remaining)
                : submissions;
        const skippedByLimit = submissions.length - submissionsToGrade.length;

        const rubric = assessment.rubricCriteria.map((c) => ({
            id: c.id,
            name: c.name,
            description: c.description,
            referenceAnswer: c.referenceAnswer,
            maxScore: Number(c.maxScore),
        }));

        const results = { graded: 0, skipped: skippedByLimit, errors: 0, details: [] as Array<{ submissionId: string; status: string; nota?: number; error?: string }> };

        // Grade sequentially to avoid rate limit issues
        for (const submission of submissionsToGrade) {
            const studentAnswer = submission.ocrTranscript?.trim() ?? "";
            if (!studentAnswer) {
                results.skipped++;
                results.details.push({ submissionId: submission.id, status: "skipped", error: "Sin texto OCR" });
                continue;
            }

            try {
                const startTime = Date.now();
                const result = await gradeSubmission({
                    assessmentTitle: assessment.title,
                    assessmentDescription: assessment.description,
                    courseName: assessment.course?.name ?? "",
                    rubricFileUrl: assessment.rubricFileUrl,
                    rubric,
                    studentAnswer,
                    passingPercentage,
                    aiConfig,
                });

                const executionTimeMs = Date.now() - startTime;

                await prisma.$transaction(async (tx) => {
                    const grading = await tx.grading.upsert({
                        where: { submissionId: submission.id },
                        update: {
                            aiTotalScore: result.totalScore,
                            aiGrade: result.nota,
                            aiGeneralFeedback: result.generalFeedback,
                            confidenceScore: result.confidenceScore,
                            status: "AI_GRADED",
                        },
                        create: {
                            submissionId: submission.id,
                            aiTotalScore: result.totalScore,
                            aiGrade: result.nota,
                            aiGeneralFeedback: result.generalFeedback,
                            confidenceScore: result.confidenceScore,
                            status: "AI_GRADED",
                        },
                    });

                    await tx.gradingDetail.deleteMany({ where: { gradingId: grading.id } });

                    for (const criterion of result.criteria) {
                        const detail = await tx.gradingDetail.create({
                            data: {
                                gradingId: grading.id,
                                rubricCriteriaId: criterion.rubricCriteriaId,
                                aiScore: criterion.score,
                                aiFeedback: criterion.feedback,
                            },
                        });

                        await tx.evaluationTrace.create({
                            data: {
                                gradingDetailId: detail.id,
                                agentRole: "Grader",
                                modelUsed: result.modelUsed,
                                chainOfThought: criterion.chainOfThought,
                                promptTokens: Math.round(result.promptTokens / result.criteria.length),
                                completionTokens: Math.round(result.completionTokens / result.criteria.length),
                                executionTimeMs,
                            },
                        });
                    }

                    // Create an immutable version snapshot
                    const versionCount = await tx.gradingVersion.count({ where: { gradingId: grading.id } });
                    const gv = await tx.gradingVersion.create({
                        data: {
                            gradingId: grading.id,
                            versionNumber: versionCount + 1,
                            modelUsed: result.modelUsed,
                            systemPrompt: assessment.aiSystemPrompt,
                            temperature: assessment.aiTemperature,
                            examType: assessment.aiExamType,
                            extraContext: assessment.aiExtraContext,
                            totalScore: result.totalScore,
                            grade: result.nota,
                            generalFeedback: result.generalFeedback,
                            confidenceScore: result.confidenceScore,
                            promptTokens: result.promptTokens,
                            completionTokens: result.completionTokens,
                            executionTimeMs,
                        },
                    });
                    for (const criterion of result.criteria) {
                        await tx.gradingVersionDetail.create({
                            data: {
                                versionId: gv.id,
                                rubricCriteriaId: criterion.rubricCriteriaId,
                                score: criterion.score,
                                feedback: criterion.feedback,
                                chainOfThought: criterion.chainOfThought,
                            },
                        });
                    }
                });

                results.graded++;
                results.details.push({ submissionId: submission.id, status: "graded", nota: result.nota });
            } catch (err) {
                results.errors++;
                results.details.push({
                    submissionId: submission.id,
                    status: "error",
                    error: err instanceof Error ? err.message : "Error desconocido",
                });
            }
        }

        return NextResponse.json({ success: true, ...results });
    } catch (error) {
        const message = error instanceof Error ? error.message : "Error en calificación masiva";
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
