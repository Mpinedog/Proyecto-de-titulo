import { prisma } from "./prisma";
import { gradeSubmission, type GradingResult, type PautaInput, type StudentInput } from "./grader";
import { routeAssessment, type RoutingDecision } from "./router";
import { getRoutingPolicies } from "./routingPolicies";
import { loadStudentInput } from "./studentImage";
import { archiveHumanAudit } from "./gradingReset";
import { linkTrace } from "./llmRun";

// 27-sep-2026: servicio único de corrección. Antes esta lógica vivía entera
// dentro de /api/evaluations/[id]/grade; separada en pasos, la usan la ruta
// (corrección normal) y, en P2, el script del benchmark (misma entrega con
// distintas configuraciones, sin tocar la corrección que ve el profesor).
//
//   1. prepareGrading(): carga la evaluación, la entrega y los archivos, y
//      decide la ruta (Agente Router).
//   2. runGrading(): corrige con el Agente Grader.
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
        criteria: Array<{ id: string; name: string; maxScore: number }>;
    };
    submission: { id: string; fileUrl: string };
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
            criteria: assessment.rubricCriteria.map((c) => ({ id: c.id, name: c.name, maxScore: Number(c.maxScore) })),
        },
        submission: { id: submission.id, fileUrl: submission.fileUrl },
        studentInput,
        pautaInput,
        decision,
        routingMs,
    };
}

export async function runGrading(
    prepared: PreparedGrading,
    options: { passingPercentage?: number; maxTokens?: number | null } = {},
): Promise<GradingResult> {
    const { assessment } = prepared;
    return gradeSubmission(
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
        },
        prepared.decision,
    );
}

/** Guarda la corrección vigente, su versión inmutable y el registro del Router. */
export async function saveGrading(prepared: PreparedGrading, result: GradingResult, executionTimeMs: number): Promise<void> {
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
                chainOfThought: decision.reasoning,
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
    });
}
