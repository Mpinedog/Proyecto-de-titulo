import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { gradeSubmission } from "@/lib/grader";
import { routeSubmission } from "@/lib/router";
import { checkCorrectionLimit } from "@/lib/correctionLimit";
import { getSession } from "@/lib/auth";
import { loadStudentInput } from "@/lib/studentImage";
import { archiveHumanAudit } from "@/lib/gradingReset";
import { linkTrace } from "@/lib/llmRun";

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const startTime = Date.now();

    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
    }

    try {
        const { id } = await context.params;
        const assessment = await prisma.assessment.findUnique({
            where: { id },
            include: {
                course: { select: { name: true, professorId: true } },
                rubricCriteria: true,
            },
        });

        if (!assessment) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }

        if (session.role !== "ADMIN" && session.id !== assessment.course.professorId) {
            return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
        }

        // Los ADMIN no están sujetos al límite de correcciones del profesor —
        // solo se enforce para quien está calificando dentro de su propio límite.
        const limitCheck = await checkCorrectionLimit(assessment.course.professorId);
        if (session.role !== "ADMIN" && !limitCheck.allowed) {
            return NextResponse.json(
                {
                    success: false,
                    error: `Límite de correcciones IA alcanzado (${limitCheck.used}/${limitCheck.limit}). Contacta al administrador para ampliar el límite.`,
                },
                { status: 429 },
            );
        }

        // 30-ago-2026: corrección holística — ya no se exige una lista de
        // RubricCriteria, se exige la pauta de corrección subida (el
        // profesor la sube en la pestaña "Rúbrica" o desde la consola de
        // auditoría de una entrega puntual).
        if (!assessment.rubricFileUrl) {
            return NextResponse.json(
                { success: false, error: "La evaluación no tiene una pauta de corrección subida. Sube la pauta antes de calificar." },
                { status: 400 },
            );
        }

        const body = await request.json();
        const passingPercentage = Number(body?.passingPercentage ?? 60);
        const submissionId = String(body?.submissionId ?? body?.recordId ?? "").trim() || null;

        // 28-ago-2026: ya no se recibe "prueba" (texto OCR) — se lee la foto
        // de la entrega directamente desde el archivo guardado en el server.
        if (!submissionId) {
            return NextResponse.json(
                { success: false, error: "submissionId es requerido" },
                { status: 400 },
            );
        }

        const submission = await prisma.submission.findFirst({
            where: { id: submissionId, assessmentId: id },
        });
        if (!submission) {
            return NextResponse.json(
                { success: false, error: "Submission no encontrado en esta evaluación" },
                { status: 404 },
            );
        }
        if (!submission.fileUrl) {
            return NextResponse.json(
                { success: false, error: "Esta entrega no tiene un archivo asociado" },
                { status: 400 },
            );
        }

        let studentInput;
        try {
            studentInput = await loadStudentInput(submission.fileUrl);
        } catch (e) {
            return NextResponse.json(
                { success: false, error: e instanceof Error ? e.message : "No se pudo leer el archivo de la entrega" },
                { status: 400 },
            );
        }

        let pautaInput;
        try {
            pautaInput = await loadStudentInput(assessment.rubricFileUrl);
        } catch (e) {
            return NextResponse.json(
                { success: false, error: e instanceof Error ? `Pauta: ${e.message}` : "No se pudo leer la pauta de corrección" },
                { status: 400 },
            );
        }

        const aiConfig = {
            examType: assessment.aiExamType as ("auto" | "math" | "humanities" | "general") | null,
            temperature: assessment.aiTemperature,
            passingPct: assessment.aiPassingPct,
            systemPrompt: assessment.aiSystemPrompt,
            extraContext: assessment.aiExtraContext,
            model: assessment.aiModel,
            maxTokens: limitCheck.maxTokensPerCorrection,
        };

        // Agente Router: decide examType/modelo/temperature antes de calificar.
        // 21-sep-2026: se le pasan las preguntas ya extraídas de la pauta
        // (assessment.rubricCriteria) para que clasifique el examType
        // pregunta por pregunta en vez de solo por el título/descripción —
        // ver detectExamTypeFromCriteria() en router.ts.
        const routingStart = Date.now();
        const routing = routeSubmission({
            assessmentTitle: assessment.title,
            assessmentDescription: assessment.description,
            courseName: assessment.course?.name ?? "",
            aiConfig,
            criteria: assessment.rubricCriteria.map((c) => ({ name: c.name, description: c.description })),
        });
        const routingExecutionTimeMs = Date.now() - routingStart;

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
                assessmentId: assessment.id,
                submissionId: submission.id,
            },
            routing,
        );

        const executionTimeMs = Date.now() - startTime;

        // Persist grading if submission exists
        if (submission) {
            await prisma.$transaction(async (tx) => {
                // 27-sep-2026: una corrección nueva de la IA reemplaza a la
                // anterior también en lo que se muestra. Antes la nota final
                // auditada quedaba pegada y tapaba el resultado nuevo (las
                // vistas muestran finalGrade ?? aiGrade). La auditoría previa
                // se archiva en su GradingVersion antes de borrarla.
                const previous = await tx.grading.findUnique({ where: { submissionId: submission.id }, select: { id: true } });
                if (previous) await archiveHumanAudit(tx, previous.id, submission.fileUrl);

                const grading = await tx.grading.upsert({
                    where: { submissionId: submission.id },
                    update: {
                        aiTotalScore: result.totalScore,
                        aiGrade: result.nota,
                        aiGeneralFeedback: result.generalFeedback,
                        confidenceScore: result.confidenceScore,
                        status: "AI_GRADED",
                        finalTotalScore: null,
                        finalGrade: null,
                        finalGeneralFeedback: null,
                        auditedById: null,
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

                // 09-sep-2026: se vuelve a poblar GradingDetail, pero ahora como
                // desglose informativo de una corrección que sigue siendo
                // holística (result.questionScores, ver grader.ts) — no como
                // la fuente de la nota (esa sigue siendo aiTotalScore). Se
                // borran los detalles de la corrección anterior de esta
                // entrega antes de crear los nuevos (misma entrega
                // re-calificada, o cambiaron los criterios de la evaluación).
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

                // Trace del Router: decisión a nivel de la entrega completa.
                await tx.evaluationTrace.create({
                    data: {
                        gradingId: grading.id,
                        submissionId: submission.id,
                        assessmentId: assessment.id,
                        professorId: assessment.course.professorId,
                        agentRole: "Router",
                        modelUsed: routing.selectedModel,
                        chainOfThought: routing.reasoning,
                        temperature: routing.temperature,
                        executionTimeMs: routingExecutionTimeMs,
                    },
                });

                // Create an immutable version snapshot
                const versionCount = await tx.gradingVersion.count({ where: { gradingId: grading.id } });
                const version = await tx.gradingVersion.create({
                    data: {
                        gradingId: grading.id,
                        versionNumber: versionCount + 1,
                        modelUsed: result.modelUsed,
                        systemPrompt: result.systemPromptUsed,
                        renderedUserPrompt: result.userPromptUsed,
                        pautaFileUrlUsed: assessment.rubricFileUrl,
                        submissionFileUrlUsed: submission.fileUrl,
                        temperature: assessment.aiTemperature,
                        examType: assessment.aiExamType,
                        extraContext: assessment.aiExtraContext,
                        totalScore: result.totalScore,
                        holisticTotalScore: result.holisticTotalScore,
                        totalSource: result.totalSource,
                        grade: result.nota,
                        generalFeedback: result.generalFeedback,
                        confidenceScore: result.confidenceScore,
                        promptTokens: result.promptTokens,
                        completionTokens: result.completionTokens,
                        executionTimeMs,
                        // 09-sep-2026: snapshot del desglose por pregunta de ESTA
                        // versión puntual (independiente de GradingDetail, que
                        // refleja la corrección vigente) — mismo patrón que ya
                        // usaba el sistema por criterio antes del 30-ago-2026.
                        details: result.questionScores.length > 0 ? {
                            create: result.questionScores.map((qs) => ({
                                rubricCriteriaId: qs.criteriaId,
                                score: qs.score,
                                feedback: qs.comment,
                            })),
                        } : undefined,
                    },
                });

                // 26-sep-2026: la ejecución del Grader ya quedó registrada al
                // momento de la llamada (src/lib/llmRun.ts); acá se enlaza con
                // la corrección y la versión que produjo.
                await linkTrace(tx, result.traceId, {
                    gradingId: grading.id,
                    gradingVersionId: version.id,
                    chainOfThought: result.chainOfThought,
                });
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
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : "Error al evaluar con IA";
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
