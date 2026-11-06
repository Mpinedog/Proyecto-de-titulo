import { Prisma } from "@prisma/client";
import { buildGraderPrompts, gradeSubmission, type GradingOptions } from "./grader";
import { estimateCostUsd, supportsToolLoop } from "./models";
import { describeProviderError, extractRubricStructureFromPauta } from "./pautaStructure";
import { prisma } from "./prisma";
import { applyQuickOverrides, maxTotal, parseCriteria } from "./quickGrading";
import { routeAssessment, type RoutingDecision } from "./router";
import { getRoutingPolicies } from "./routingPolicies";
import { loadStudentInput } from "./studentImage";
import { TRANSCRIBE_PROMPT, TRANSCRIBE_SYSTEM, transcribeExam } from "./transcriber";

// 06-nov-2026: corrección rápida (/admin/correccion-rapida, solo ADMIN). Corre
// el mismo pipeline que una evaluación (Agente de pauta → Router → Ingesta →
// Grader, con las mismas funciones de producción) sobre una pauta y exámenes
// subidos acá, sin curso, evaluación ni alumnos: lo que antes se hacía por
// terminal con scripts. No toca ninguna evaluación ni nota; cada llamada queda
// en el registro de ejecuciones sin evaluación, atribuida a quien corrige.

type Session = Prisma.QuickGradingSessionGetPayload<object>;

/** Ruta del Router para la sesión, con los ajustes de la corrección rápida. */
export async function quickRoute(session: Session): Promise<RoutingDecision> {
    const policies = await getRoutingPolicies();
    const decision = routeAssessment(
        {
            subjectCategory: session.subject,
            subjectCategorySource: session.subjectSource,
            modelOverride: session.modelOverride,
            temperatureOverride: session.temperatureOverride,
        },
        policies,
    );
    const policy = policies.find((p) => p.id === decision.policyId);
    return applyQuickOverrides(decision, policy?.tools ?? false, { twoStep: session.twoStep, tools: session.tools }, supportsToolLoop(decision.model));
}

/** Opciones del Grader que salen de la sesión (prompts propios incluidos). */
export function quickGradingOptions(session: Session): GradingOptions {
    return {
        systemPrompt: session.graderSystem,
        instructionsTemplate: session.graderInstructions,
        extraContext: session.extraContext,
        passingPct: session.passingPct,
    };
}

/** "por defecto" si la sesión usa los prompts de producción, "modificado" si no. */
export function promptLabel(...texts: Array<string | null | undefined>): string {
    return texts.some((t) => t?.trim()) ? "modificado" : "por defecto";
}

/** Las preguntas de la sesión, como las recibe el Grader. */
function graderCriteria(session: Session) {
    return parseCriteria(session.criteria).map((c) => ({ id: c.id, name: c.name, maxScore: c.maxScore, description: c.description, referenceAnswer: c.referenceAnswer }));
}

/**
 * Vista previa de lo que recibirá cada modelo con la configuración actual,
 * sin llamar a ninguno: los prompts ya armados y el orden de los bloques.
 */
export function quickPromptPreview(session: Session, decision: RoutingDecision) {
    const criteria = graderCriteria(session);
    const ctx = {
        assessmentTitle: session.title,
        assessmentDescription: null,
        courseName: decision.subjectLabel,
        maxTotalScore: maxTotal(criteria),
        criteria,
        // Solo importa si hay o no transcripción: el texto real depende de cada examen.
        transcription: decision.twoStep ? "(transcripción)" : null,
    };
    const grader = buildGraderPrompts(ctx, decision, quickGradingOptions(session));
    return {
        twoStep: decision.twoStep,
        graderSystem: grader.system,
        graderUser: grader.user,
        withTools: grader.withTools,
        transcribeSystem: session.transcribeSystem?.trim() || TRANSCRIBE_SYSTEM,
        transcribePrompt: session.transcribePrompt?.trim() || TRANSCRIBE_PROMPT,
    };
}

/** Lee la pauta con el Agente de pauta y guarda preguntas, asignatura y consumo (o el error). */
export async function readQuickPauta(sessionId: string, professorId: string) {
    const session = await prisma.quickGradingSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new Error("Sesión no encontrada");
    try {
        const [pautaInput, policies] = await Promise.all([loadStudentInput(session.pautaFileUrl), getRoutingPolicies()]);
        const structure = await extractRubricStructureFromPauta(
            pautaInput,
            null,
            policies.map((p) => ({ subject: p.subject, label: p.label })),
            { title: session.title, courseName: "", description: null },
            professorId,
        );
        const criteria = parseCriteria(structure.criteria.map((c, i) => ({ ...c, id: `q${i + 1}` })));
        return prisma.quickGradingSession.update({
            where: { id: sessionId },
            data: {
                criteria: criteria as unknown as Prisma.InputJsonValue,
                // Una asignatura fijada a mano se respeta al volver a leer la pauta.
                ...(session.subjectSource === "profesor" ? {} : { subject: structure.subject, subjectSource: structure.subject ? "agente" : null }),
                subjectReason: structure.subjectReason,
                pautaModel: structure.modelUsed,
                pautaError: structure.fallbackNote,
                pautaPromptTokens: structure.usage.promptTokens,
                pautaCompletionTokens: structure.usage.completionTokens,
                pautaCostUsd: estimateCostUsd(structure.modelUsed, structure.usage),
            },
        });
    } catch (e) {
        return prisma.quickGradingSession.update({
            where: { id: sessionId },
            data: { pautaError: `No se pudo leer la pauta: ${e instanceof Error ? e.message : describeProviderError(e)} Define las preguntas a mano o vuelve a intentarlo.` },
        });
    }
}

/**
 * Corrige un examen de la sesión con su configuración actual y guarda la
 * corrida (también si falla). En dos pasos reutiliza la transcripción guardada
 * del archivo salvo que se pida una nueva, como en producción.
 */
export async function gradeQuickFile(sessionId: string, fileId: string, opts: { retranscribe: boolean }, userId: string) {
    const session = await prisma.quickGradingSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new Error("Sesión no encontrada");
    const file = await prisma.quickGradingFile.findFirst({ where: { id: fileId, sessionId } });
    if (!file) throw new Error("Examen no encontrado");
    const criteria = parseCriteria(session.criteria);
    if (criteria.length === 0) throw new Error("La sesión no tiene preguntas con puntaje: vuelve a leer la pauta o defínelas a mano.");
    const maxScore = maxTotal(criteria);
    if (maxScore <= 0) throw new Error("El puntaje máximo de las preguntas suma 0.");

    const started = Date.now();
    const [studentInput, pautaInput, decision] = await Promise.all([
        loadStudentInput(file.fileUrl),
        loadStudentInput(session.pautaFileUrl),
        quickRoute(session),
    ]);
    const base = {
        sessionId,
        fileId,
        createdById: userId,
        maxScore,
        subject: decision.subject,
        model: decision.model,
        twoStep: decision.twoStep,
        tools: decision.tools,
        routingReasoning: decision.reasoning,
        graderPromptLabel: promptLabel(session.graderSystem, session.graderInstructions),
    };

    // Paso 1 (si la ruta lo pide): Agente de Ingesta.
    let transcription: string | null = null;
    let transcriptionMode: string | null = null;
    let ingestaFallback: string | null = null;
    let ingestaTraceId: string | null = null;
    let transcribeModel: string | null = null;
    let tUsage = { promptTokens: 0, completionTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };
    let tCost = 0;
    if (decision.twoStep) {
        if (file.transcription && !opts.retranscribe) {
            transcription = file.transcription;
            transcriptionMode = "reutilizada";
            transcribeModel = file.transcriptionModel;
        } else {
            try {
                const t = await transcribeExam(
                    studentInput,
                    { routingPolicyId: decision.policyId, professorId: userId },
                    { system: session.transcribeSystem, prompt: session.transcribePrompt, model: session.transcribeModelOverride },
                );
                transcription = t.text;
                transcriptionMode = "nueva";
                transcribeModel = t.modelUsed;
                ingestaTraceId = t.traceId;
                if (t.usage) tUsage = t.usage;
                tCost = estimateCostUsd(t.modelUsed, tUsage) ?? 0;
                await prisma.quickGradingFile.update({
                    where: { id: fileId },
                    data: { transcription: t.text, transcriptionModel: t.modelUsed, transcribedAt: new Date() },
                });
            } catch (e) {
                ingestaFallback = `El Agente de Ingesta no pudo transcribir el examen (${describeProviderError(e)}); se corrigió en un paso con el archivo.`;
            }
        }
    }
    const ingesta = {
        transcriptionMode,
        ingestaFallback,
        ingestaTraceId,
        transcribeModel,
        transcribePromptTokens: tUsage.promptTokens,
        transcribeCompletionTokens: tUsage.completionTokens,
        // Una transcripción reutilizada se hizo con los prompts de ese momento.
        transcribePromptLabel: transcriptionMode === "nueva" ? promptLabel(session.transcribeSystem, session.transcribePrompt, session.transcribeModelOverride) : null,
    };

    // Paso 2: Agente Grader, con la ruta decidida.
    try {
        const result = await gradeSubmission(
            {
                assessmentTitle: session.title,
                assessmentDescription: null,
                courseName: decision.subjectLabel,
                maxTotalScore: maxScore,
                studentInput,
                pautaInput,
                passingPercentage: session.passingPct,
                options: quickGradingOptions(session),
                criteria: graderCriteria(session),
                transcription,
                professorId: userId,
            },
            decision,
        );
        const gCost = estimateCostUsd(result.modelUsed, {
            promptTokens: result.promptTokens,
            completionTokens: result.completionTokens,
            cacheCreationTokens: result.cacheCreationTokens,
            cacheReadTokens: result.cacheReadTokens,
        });
        const byId = new Map(result.questionScores.map((q) => [q.criteriaId, q]));
        return prisma.quickGradingRun.create({
            data: {
                ...base,
                ...ingesta,
                status: "ok",
                model: result.modelUsed,
                totalScore: result.totalScore,
                grade: result.nota,
                confidence: result.confidenceScore,
                totalSource: result.totalSource,
                generalFeedback: result.generalFeedback,
                reasoning: result.chainOfThought,
                questionScores: criteria.map((c) => ({
                    name: c.name,
                    maxScore: c.maxScore,
                    score: byId.get(c.id)?.score ?? null,
                    comment: byId.get(c.id)?.comment ?? "",
                })),
                thinkingMode: result.thinkingMode,
                effort: result.effort,
                temperature: result.temperature,
                gradePromptTokens: result.promptTokens,
                gradeCompletionTokens: result.completionTokens,
                costUsd: gCost === null ? null : gCost + tCost,
                seconds: (Date.now() - started) / 1000,
                graderTraceId: result.traceId,
                systemPromptUsed: result.systemPromptUsed,
                userPromptUsed: result.userPromptUsed,
            },
        });
    } catch (e) {
        return prisma.quickGradingRun.create({
            data: {
                ...base,
                ...ingesta,
                status: "error",
                errorMessage: `El Grader no pudo corregir: ${describeProviderError(e)}`,
                costUsd: tCost || null,
                seconds: (Date.now() - started) / 1000,
            },
        });
    }
}
