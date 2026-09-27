import Anthropic from "@anthropic-ai/sdk";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

// 26-sep-2026: toda llamada a un LLM pasa por acá y queda registrada en
// EvaluationTrace, incluidas las que fallan. Antes solo se registraba la
// corrección cuando todo salía bien (y la del Agente de pauta nunca), así que
// un JSON inválido, un timeout o un error de la API no dejaban rastro.
//
// El registro se escribe en el momento de la llamada, antes de que exista el
// Grading; quien llama lo enlaza después con linkTrace() y, si la respuesta
// no sirve (p. ej. JSON inválido), lo marca con markTraceFailed().
// Registrar nunca rompe la corrección: si falla la escritura, solo se loguea.

export type AgentRole = "Grader" | "Pauta";

export type TraceStatus = "ok" | "error" | "json_invalido" | "sin_resultado" | "truncado";

export interface LlmRunInput {
    agentRole: AgentRole;
    model: string;
    temperature: number;
    maxTokens: number;
    system: string;
    // Texto de instrucciones que se envía (los archivos adjuntos no se guardan).
    userPrompt: string;
    // Mensaje completo: archivos adjuntos (pauta, examen) + el texto de instrucciones.
    content: Anthropic.ContentBlockParam[];
    assessmentId?: string | null;
    submissionId?: string | null;
}

export interface LlmRunResult {
    text: string;
    traceId: string | null;
    promptTokens: number;
    completionTokens: number;
    cacheCreationTokens: number;
    cacheReadTokens: number;
    executionTimeMs: number;
}

let client: Anthropic | null = null;

function getClient(): Anthropic {
    if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    return client;
}

async function writeTrace(data: Prisma.EvaluationTraceUncheckedCreateInput): Promise<string | null> {
    try {
        // 27-sep-2026: se guarda el profesor dueño del curso para que el
        // registro siga atribuido (costos, límite de correcciones) aunque
        // después se borre la evaluación.
        if (data.assessmentId && !data.professorId) {
            const assessment = await prisma.assessment.findUnique({
                where: { id: data.assessmentId },
                select: { course: { select: { professorId: true } } },
            });
            data = { ...data, professorId: assessment?.course.professorId ?? null };
        }
        const trace = await prisma.evaluationTrace.create({ data, select: { id: true } });
        return trace.id;
    } catch (e) {
        console.error("[llmRun] no se pudo registrar la ejecución", e);
        return null;
    }
}

export async function runLlm(input: LlmRunInput): Promise<LlmRunResult> {
    const base = {
        agentRole: input.agentRole,
        modelUsed: input.model,
        temperature: input.temperature,
        maxTokens: input.maxTokens,
        systemPrompt: input.system,
        userPrompt: input.userPrompt,
        assessmentId: input.assessmentId ?? null,
        submissionId: input.submissionId ?? null,
    };
    const start = Date.now();

    let response: Anthropic.Message;
    try {
        response = await getClient().messages.create({
            model: input.model,
            max_tokens: input.maxTokens,
            temperature: input.temperature,
            system: input.system,
            messages: [{ role: "user", content: input.content }],
        });
    } catch (e) {
        await writeTrace({
            ...base,
            status: "error",
            errorMessage: e instanceof Error ? e.message : String(e),
            executionTimeMs: Date.now() - start,
        });
        throw e;
    }

    const executionTimeMs = Date.now() - start;
    // Solo los bloques de texto: con razonamiento extendido la respuesta
    // también trae bloques "thinking" antes del texto.
    const text = response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
    const usage = {
        promptTokens: response.usage.input_tokens,
        completionTokens: response.usage.output_tokens,
        cacheCreationTokens: response.usage.cache_creation_input_tokens ?? 0,
        cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
    };
    const truncated = response.stop_reason === "max_tokens";

    const traceId = await writeTrace({
        ...base,
        ...usage,
        status: truncated ? "truncado" : "ok",
        errorMessage: truncated ? `La respuesta se cortó al llegar al máximo de ${input.maxTokens} tokens.` : null,
        rawResponse: text,
        executionTimeMs,
    });

    return { text, traceId, ...usage, executionTimeMs };
}

/** La llamada respondió, pero la respuesta no sirve (JSON inválido, sin preguntas...). */
export async function markTraceFailed(traceId: string | null, status: TraceStatus, errorMessage: string): Promise<void> {
    if (!traceId) return;
    try {
        await prisma.evaluationTrace.update({ where: { id: traceId }, data: { status, errorMessage } });
    } catch (e) {
        console.error("[llmRun] no se pudo marcar la ejecución como fallida", e);
    }
}

/** Enlaza la ejecución con la corrección y la versión que produjo. */
export async function linkTrace(
    tx: Prisma.TransactionClient,
    traceId: string | null,
    data: { gradingId: string; gradingVersionId?: string; chainOfThought?: string },
): Promise<void> {
    if (!traceId) return;
    await tx.evaluationTrace.update({ where: { id: traceId }, data });
}
