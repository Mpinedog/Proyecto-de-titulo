import { prisma } from "./prisma";
import { gradeSubmission, type GradingResult, type PautaInput, type StudentInput } from "./grader";
import { routeAssessment, type RoutingDecision } from "./router";
import { getRoutingPolicies } from "./routingPolicies";
import { loadStudentInput } from "./studentImage";
import { archiveHumanAudit } from "./gradingReset";
import { linkTrace } from "./llmRun";
import { transcribeExam, type Transcription } from "./transcriber";
import { describeProviderError } from "./pautaStructure";
import { sortCriteria } from "./criteriaOrder";

// 27-sep-2026: servicio único de corrección. Antes esta lógica vivía entera
// dentro de /api/evaluations/[id]/grade; separada en pasos, la usan la ruta
// (corrección normal) y, en P2, el script del benchmark (misma entrega con
// distintas configuraciones, sin tocar la corrección que ve el profesor).
//
//   1. prepareGrading(): carga la evaluación, la entrega y los archivos, y
//      decide la ruta (Agente Router).
//   2. runGrading(): corrige con el Agente Grader. 18-oct-2026: si la política
//      de la asignatura pide dos pasos, antes transcribe el examen con el
//      Agente de Ingesta (transcriber.ts) y el Grader corrige sobre el texto.
//   3. saveGrading(): guarda la corrección, su versión y el registro.

/** Error con un código HTTP y un mensaje apto para mostrar al profesor. */
export class GradingError extends Error {
    constructor(message: string, readonly status: number) {
        super(message);
    }
}

export interface PreparedGrading {
    assessment: {
        id: string;
        title: string;
        description: string | null;
        courseName: string;
        professorId: string;
        maxTotalScore: number;
        rubricFileUrl: string;
        aiPassingPct: number | null;
        aiSystemPrompt: string | null;
        aiExtraContext: string | null;
        criteria: Array<{ id: string; name: string; maxScore: number; isBonus: boolean }>;
    };
    // transcription: la guardada en la entrega, solo si salió del archivo actual;
    // transcriptionEdited: si el profesor la corrigió en la consola.
    submission: { id: string; fileUrl: string; transcription: string | null; transcriptionEdited: boolean };
    studentInput: StudentInput;
    pautaInput: PautaInput;
    decision: RoutingDecision;
    routingMs: number;
}

export async function prepareGrading(assessmentId: string, submissionId: string): Promise<PreparedGrading> {
    const assessment = await prisma.assessment.findUnique({
        where: { id: assessmentId },
        include: { course: { select: { name: true, professorId: true } }, rubricCriteria: true },
    });
    if (!assessment) throw new GradingError("Evaluación no encontrada", 404);
    if (!assessment.rubricFileUrl) {
        throw new GradingError("La evaluación no tiene una pauta de corrección subida. Sube la pauta antes de calificar.", 400);
    }
    // 11-oct-2026: la lista de preguntas dejó de ser opcional. La nota es la
    // suma por pregunta y el puntaje máximo sale de esa lista; sin ella (p. ej.
    // si el Agente de pauta falló al subir la pauta) la corrección se calculaba
    // sobre el máximo por defecto (100) y la nota no significaba nada.
    if (assessment.rubricCriteria.length === 0) {
        throw new GradingError("La pauta está subida, pero la evaluación no tiene preguntas con puntaje. Vuelve a leer la pauta con IA o define las preguntas a mano en la pestaña Rúbrica antes de calificar.", 400);
    }

    const submission = await prisma.submission.findFirst({ where: { id: submissionId, assessmentId } });
    if (!submission) throw new GradingError("La entrega no pertenece a esta evaluación", 404);
    if (!submission.fileUrl) throw new GradingError("Esta entrega no tiene un archivo asociado", 400);

    let studentInput: StudentInput;
    try {
        studentInput = await loadStudentInput(submission.fileUrl);
    } catch (e) {
        throw new GradingError(e instanceof Error ? e.message : "No se pudo leer el archivo de la entrega", 400);
    }
    let pautaInput: PautaInput;
    try {
        pautaInput = await loadStudentInput(assessment.rubricFileUrl);
    } catch (e) {
        throw new GradingError(e instanceof Error ? `Pauta: ${e.message}` : "No se pudo leer la pauta de corrección", 400);
    }

    // Agente Router: la ruta sale de la asignatura y la tabla de ruteo.
    const routingStart = Date.now();
    const decision = routeAssessment(
        {
            subjectCategory: assessment.subjectCategory,
            subjectCategorySource: assessment.subjectCategorySource,
            modelOverride: assessment.aiModel,
            temperatureOverride: assessment.aiTemperature,
        },
        await getRoutingPolicies(),
    );
    const routingMs = Date.now() - routingStart;

    return {
        assessment: {
            id: assessment.id,
            title: assessment.title,
            description: assessment.description,
            courseName: assessment.course.name,
            professorId: assessment.course.professorId,
            maxTotalScore: Number(assessment.maxTotalScore),
            rubricFileUrl: assessment.rubricFileUrl,
            aiPassingPct: assessment.aiPassingPct,
            aiSystemPrompt: assessment.aiSystemPrompt,
            aiExtraContext: assessment.aiExtraContext,
            // 04-dic-2026: en el orden de la pauta (sin ORDER BY, Postgres las devolvía revueltas).
            criteria: sortCriteria(assessment.rubricCriteria).map((c) => ({ id: c.id, name: c.name, maxScore: Number(c.maxScore), isBonus: c.isBonus })),
        },
        submission: {
            id: submission.id,
            fileUrl: submission.fileUrl,
            transcription: submission.transcriptionFileUrl === submission.fileUrl ? submission.transcription : null,
            transcriptionEdited: submission.transcriptionFileUrl === submission.fileUrl && !!submission.transcriptionEditedAt,
        },
        studentInput,
        pautaInput,
        decision,
        routingMs,
    };
}

export interface ServiceGradingResult extends GradingResult {
    // Ejecución del Agente de Ingesta en esta corrección (null si no hubo o si
    // se reutilizó la transcripción guardada), para enlazarla al guardar.
    ingestaTraceId: string | null;
    // Por qué se corrigió en un paso aunque la política pedía dos.
    ingestaFallback: string | null;
    // La transcripción usada la había corregido el profesor.
    transcriptionEdited: boolean;
}

/**
 * Guarda una transcripción nueva del Agente de Ingesta en la entrega. Reemplaza
 * la anterior, también si el profesor la había corregido.
 */
export async function storeTranscription(submissionId: string, fileUrl: string, transcription: Transcription): Promise<void> {
    await prisma.submission.update({
        where: { id: submissionId },
        data: {
            transcription: transcription.text,
            transcriptionFileUrl: fileUrl,
            transcriptionModel: transcription.modelUsed,
            transcribedAt: new Date(),
            transcriptionEditedAt: null,
            transcriptionEditedById: null,
        },
    });
}

/**
 * Transcripción para la corrección en dos pasos: la guardada en la entrega o
 * una nueva, que se guarda para no pagarla de nuevo al volver a corregir. Si el
 * Agente de Ingesta falla, la corrección sigue en un paso (devuelve el motivo).
 */
async function ensureTranscription(
    prepared: PreparedGrading,
): Promise<{ text: string | null; traceId: string | null; fallback: string | null }> {
    if (prepared.submission.transcription) return { text: prepared.submission.transcription, traceId: null, fallback: null };

    let transcription;
    try {
        transcription = await transcribeExam(prepared.studentInput, {
            assessmentId: prepared.assessment.id,
            submissionId: prepared.submission.id,
            routingPolicyId: prepared.decision.policyId,
        });
    } catch (e) {
        return {
            text: null,
            traceId: null,
            fallback: `El Agente de Ingesta no pudo transcribir el examen (${describeProviderError(e)}); se corrigió en un paso con el archivo.`,
        };
    }
    try {
        await storeTranscription(prepared.submission.id, prepared.submission.fileUrl, transcription);
    } catch (e) {
        // Sin guardar, la próxima corrección vuelve a transcribir; esta sigue igual.
        console.error("[gradingService] no se pudo guardar la transcripción", e);
    }
    return { text: transcription.text, traceId: transcription.traceId, fallback: null };
}

export async function runGrading(
    prepared: PreparedGrading,
    options: { passingPercentage?: number; maxTokens?: number | null } = {},
): Promise<ServiceGradingResult> {
    const { assessment } = prepared;
    const ingesta = prepared.decision.twoStep
        ? await ensureTranscription(prepared)
        : { text: null, traceId: null, fallback: null };
    const result = await gradeSubmission(
        {
            assessmentTitle: assessment.title,
            assessmentDescription: assessment.description,
            courseName: assessment.courseName,
            maxTotalScore: assessment.maxTotalScore,
            studentInput: prepared.studentInput,
            pautaInput: prepared.pautaInput,
            passingPercentage: options.passingPercentage,
            options: {
                systemPrompt: assessment.aiSystemPrompt,
                extraContext: assessment.aiExtraContext,
                passingPct: assessment.aiPassingPct,
                maxTokens: options.maxTokens,
            },
            criteria: assessment.criteria,
            assessmentId: assessment.id,
            submissionId: prepared.submission.id,
            transcription: ingesta.text,
        },
        prepared.decision,
    );
    return {
        ...result,
        ingestaTraceId: ingesta.traceId,
        ingestaFallback: ingesta.fallback,
        // Solo si se reutilizó la guardada (una recién transcrita no tiene ediciones).
        transcriptionEdited: !!ingesta.text && !ingesta.traceId && prepared.submission.transcriptionEdited,
    };
}

/** Guarda la corrección vigente, su versión inmutable y el registro del Router. */
export async function saveGrading(prepared: PreparedGrading, result: ServiceGradingResult, executionTimeMs: number): Promise<void> {
    const { assessment, submission, decision } = prepared;
    await prisma.$transaction(async (tx) => {
        // Una corrección nueva reemplaza a la anterior también en lo que se
        // muestra; la auditoría previa del profesor se archiva en su versión.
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

        // Desglose por pregunta de la corrección vigente.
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
                subjectCategory: result.subject,
                routingPolicyId: decision.policyId,
                thinkingMode: result.thinkingMode,
                effort: result.effort,
                temperature: result.temperature,
                extraContext: assessment.aiExtraContext,
                totalScore: result.totalScore,
                holisticTotalScore: result.holisticTotalScore,
                totalSource: result.totalSource,
                transcriptionUsed: result.transcriptionUsed,
                transcriptionEdited: result.transcriptionEdited,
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

        // Decisión del Router, enlazada a la versión que corrigió. Es código,
        // no una llamada a un LLM: modelUsed es el modelo que eligió (sin
        // tokens), y chainOfThought, el porqué de la ruta.
        await tx.evaluationTrace.create({
            data: {
                gradingId: grading.id,
                gradingVersionId: version.id,
                submissionId: submission.id,
                assessmentId: assessment.id,
                professorId: assessment.professorId,
                routingPolicyId: decision.policyId,
                agentRole: "Router",
                modelUsed: decision.model,
                chainOfThought: result.ingestaFallback ? `${decision.reasoning} ${result.ingestaFallback}` : decision.reasoning,
                thinkingMode: decision.thinking,
                effort: decision.effort,
                temperature: decision.temperature,
                executionTimeMs: prepared.routingMs,
            },
        });

        // La ejecución del Grader quedó registrada al momento de la llamada
        // (src/lib/llmRun.ts); acá se enlaza con la corrección y la versión.
        await linkTrace(tx, result.traceId, {
            gradingId: grading.id,
            gradingVersionId: version.id,
            chainOfThought: result.chainOfThought,
        });
        // Transcripción hecha en esta corrección (si se reutilizó, su ejecución
        // ya quedó enlazada a la corrección en que se hizo).
        await linkTrace(tx, result.ingestaTraceId, { gradingId: grading.id, gradingVersionId: version.id });
    });
}
