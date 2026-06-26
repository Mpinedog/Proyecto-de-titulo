import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { gradeSubmission } from "@/lib/grader";
import { checkCorrectionLimit } from "@/lib/correctionLimit";

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const startTime = Date.now();

    try {
        const { id } = await context.params;
        const assessment = await prisma.assessment.findUnique({
            where: { id },
            include: {
                rubricCriteria: { orderBy: { name: "asc" } },
                course: { select: { name: true, professorId: true } },
            },
        });

        if (!assessment) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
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

        if (assessment.rubricCriteria.length === 0) {
            return NextResponse.json(
                { success: false, error: "La evaluación no tiene rúbrica configurada" },
                { status: 400 },
            );
        }

        const body = await request.json();
        const prueba = String(body?.prueba ?? "").trim();
        const passingPercentage = Number(body?.passingPercentage ?? 60);
        const submissionId = String(body?.submissionId ?? body?.recordId ?? "").trim() || null;

        if (!prueba) {
            return NextResponse.json(
                { success: false, error: "El texto de la prueba es requerido" },
                { status: 400 },
            );
        }

        // Verify submission belongs to this assessment
        let submission = null;
        if (submissionId) {
            submission = await prisma.submission.findFirst({
                where: { id: submissionId, assessmentId: id },
            });
            if (!submission) {
                return NextResponse.json(
                    { success: false, error: "Submission no encontrado en esta evaluación" },
                    { status: 404 },
                );
            }
        }

        const result = await gradeSubmission({
            assessmentTitle: assessment.title,
            assessmentDescription: assessment.description,
            courseName: assessment.course?.name ?? "",
            rubricFileUrl: assessment.rubricFileUrl,
            rubric: assessment.rubricCriteria.map((c) => ({
                id: c.id,
                name: c.name,
                description: c.description,
                referenceAnswer: c.referenceAnswer,
                maxScore: Number(c.maxScore),
            })),
            studentAnswer: prueba,
            passingPercentage,
            aiConfig: {
                examType: assessment.aiExamType as ("auto" | "math" | "humanities" | "general") | null,
                temperature: assessment.aiTemperature,
                passingPct: assessment.aiPassingPct,
                systemPrompt: assessment.aiSystemPrompt,
                extraContext: assessment.aiExtraContext,
                model: assessment.aiModel,
                maxTokens: limitCheck.maxTokensPerCorrection,
            },
        });

        const executionTimeMs = Date.now() - startTime;

        // Persist grading if submission exists
        if (submission) {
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
        }

        return NextResponse.json({
            success: true,
            evaluationId: id,
            examType: result.examType,
            puntajeObtenido: result.totalScore,
            puntajeMaximo: result.maxScore,
            porcentaje: result.porcentaje,
            nota: result.nota,
            passingPercentage,
            retroalimentacion: result.generalFeedback,
            confidenceScore: result.confidenceScore,
            modelUsed: result.modelUsed,
            promptTokens: result.promptTokens,
            completionTokens: result.completionTokens,
            executionTimeMs: result.executionTimeMs,
            detalle: result.criteria.map((c) => ({
                rubricCriteriaId: c.rubricCriteriaId,
                puntaje: c.score,
                comentario: c.feedback,
                razonamiento: c.chainOfThought,
            })),
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : "Error al evaluar con IA";
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
