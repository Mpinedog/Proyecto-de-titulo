import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { gradeSubmission, type PautaInput } from "@/lib/grader";
import { routeSubmission } from "@/lib/router";
import { checkCorrectionLimit } from "@/lib/correctionLimit";
import { getSession } from "@/lib/auth";
import { loadStudentInput } from "@/lib/studentImage";

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
    }

    try {
        const { id } = await context.params;
        const body = await request.json().catch(() => ({})) as { onlyPending?: boolean; passingPercentage?: number };
        const onlyPending = body?.onlyPending !== false; // default true
        const passingPercentage = Number(body?.passingPercentage ?? 60);

        const assessment = await prisma.assessment.findUnique({
            where: { id },
            include: {
                course: { select: { name: true, professorId: true } },
                rubricCriteria: true,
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

        if (session.role !== "ADMIN" && session.id !== assessment.course.professorId) {
            return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
        }

        // 30-ago-2026: corrección holística — ya no se exige una lista de
        // RubricCriteria, se exige la pauta de corrección subida.
        if (!assessment.rubricFileUrl) {
            return NextResponse.json(
                { success: false, error: "La evaluación no tiene una pauta de corrección subida. Sube la pauta antes de calificar." },
                { status: 400 },
            );
        }

        // Entregas con un archivo asociado (28-ago-2026: ya no se filtra por
        // ocrTranscript — se corrige mirando la imagen directamente).
        const submissions = await prisma.submission.findMany({
            where: {
                assessmentId: id,
                fileUrl: { not: null },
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
                message: "No hay entregas pendientes con un archivo para calificar",
                graded: 0,
                skipped: 0,
                errors: 0,
            });
        }

        // Los ADMIN no están sujetos al límite de correcciones del profesor —
        // ni al rechazo por límite alcanzado ni al recorte del batch por "remaining".
        const isAdmin = session.role === "ADMIN";
        const limitCheck = await checkCorrectionLimit(assessment.course.professorId);
        if (!isAdmin && !limitCheck.allowed) {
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
            !isAdmin && limitCheck.remaining !== null
                ? submissions.slice(0, limitCheck.remaining)
                : submissions;
        const skippedByLimit = submissions.length - submissionsToGrade.length;

        // La pauta es la misma para todo el batch — se carga una sola vez.
        let pautaInput: PautaInput;
        try {
            pautaInput = await loadStudentInput(assessment.rubricFileUrl);
        } catch (e) {
            return NextResponse.json(
                { success: false, error: e instanceof Error ? `Pauta: ${e.message}` : "No se pudo leer la pauta de corrección" },
                { status: 400 },
            );
        }

        // Agente Router: la evaluación (título/descripción/curso/aiConfig) es
        // la misma para todas las entregas de este batch, así que la decisión
        // de routing se toma una sola vez y se reutiliza para cada submission.
        // 21-sep-2026: se le pasan las preguntas ya extraídas de la pauta
        // (assessment.rubricCriteria) para que clasifique el examType
        // pregunta por pregunta — ver detectExamTypeFromCriteria() en router.ts.
        const routingStart = Date.now();
        const routing = routeSubmission({
            assessmentTitle: assessment.title,
            assessmentDescription: assessment.description,
            courseName: assessment.course?.name ?? "",
            aiConfig,
            criteria: assessment.rubricCriteria.map((c) => ({ name: c.name, description: c.description })),
        });
        const routingExecutionTimeMs = Date.now() - routingStart;

        const results = { graded: 0, skipped: skippedByLimit, errors: 0, details: [] as Array<{ submissionId: string; status: string; nota?: number; error?: string }> };

        // Grade sequentially to avoid rate limit issues
        for (const submission of submissionsToGrade) {
            let studentInput;
            try {
                studentInput = await loadStudentInput(submission.fileUrl ?? "");
            } catch (e) {
                results.skipped++;
                results.details.push({
                    submissionId: submission.id,
                    status: "skipped",
                    error: e instanceof Error ? e.message : "Formato no soportado",
                });
                continue;
            }

            try {
                const startTime = Date.now();
                const result = await gradeSubmission(
                    {
                        assessmentTitle: assessment.title,
                        assessmentDescription: assessment.description,
                        courseName: assessment.course?.name ?? "",
                        maxTotalScore: Number(assessment.maxTotalScore),
                        studentInput,
                        pautaInput,
                        passingPercentage,
                        aiConfig,
                        criteria: assessment.rubricCriteria.map((c) => ({ id: c.id, name: c.name, maxScore: Number(c.maxScore) })),
                    },
                    routing,
                );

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

                    // 09-sep-2026: desglose por pregunta de la corrección holística
                    // (result.questionScores, ver grader.ts) — no reemplaza
                    // aiTotalScore como fuente de la nota, es solo el detalle
                    // para la tabla de resultados.
                    await tx.gradingDetail.deleteMany({ where: { gradingId: grading.id } });
                    if (result.questionScores.length > 0) {
                        await tx.gradingDetail.createMany({
                            data: result.questionScores.map((qs) => ({
                                gradingId: grading.id,
                                rubricCriteriaId: qs.criteriaId,
                                aiScore: qs.score,
                                aiFeedback: qs.comment,
                            })),
                        });
                    }

                    await tx.evaluationTrace.create({
                        data: {
                            gradingId: grading.id,
                            agentRole: "Router",
                            modelUsed: routing.selectedModel,
                            chainOfThought: routing.reasoning,
                            executionTimeMs: routingExecutionTimeMs,
                        },
                    });

                    await tx.evaluationTrace.create({
                        data: {
                            gradingId: grading.id,
                            agentRole: "Grader",
                            modelUsed: result.modelUsed,
                            chainOfThought: result.chainOfThought,
                            promptTokens: result.promptTokens,
                            completionTokens: result.completionTokens,
                            executionTimeMs,
                        },
                    });

                    // Create an immutable version snapshot
                    const versionCount = await tx.gradingVersion.count({ where: { gradingId: grading.id } });
                    await tx.gradingVersion.create({
                        data: {
                            gradingId: grading.id,
                            versionNumber: versionCount + 1,
                            modelUsed: result.modelUsed,
                            systemPrompt: result.systemPromptUsed,
                            renderedUserPrompt: result.userPromptUsed,
                            pautaFileUrlUsed: assessment.rubricFileUrl,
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
                            details: result.questionScores.length > 0 ? {
                                create: result.questionScores.map((qs) => ({
                                    rubricCriteriaId: qs.criteriaId,
                                    score: qs.score,
                                    feedback: qs.comment,
                                })),
                            } : undefined,
                        },
                    });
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
