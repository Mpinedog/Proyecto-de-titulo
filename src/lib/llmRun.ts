import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { FinishReason, GoogleGenAI, MediaResolution, ThinkingLevel, type GenerateContentConfig, type Part } from "@google/genai";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import type { GradingTool } from "./gradingTools";
import { DEFAULT_MAX_TOOL_STEPS, runToolLoop } from "./toolLoop";
import { createGeminiToolSession } from "./toolLoopGemini";
import { converse, createBedrockToolSession, toBedrockContent } from "./toolLoopBedrock";
import { ensureModelCatalog } from "./bedrockCatalog";
import { retryNote, withRetry, type RetryLog, type RetryOptions } from "./llmRetry";
import {
    PROVIDERS,
    getModel,
    modelLabel,
    resolveGenerationParams,
    supportsToolLoop,
    type ModelInfo,
    type Effort,
    type Provider,
    type ThinkingMode,
} from "./models";

// 26-sep-2026: toda llamada a un LLM pasa por acá y queda registrada en
// EvaluationTrace, incluidas las que fallan. Antes solo se registraba la
// corrección cuando todo salía bien (y la del Agente de pauta nunca), así que
// un JSON inválido, un timeout o un error de la API no dejaban rastro.
//
// El registro se escribe en el momento de la llamada, antes de que exista el
// Grading; quien llama lo enlaza después con linkTrace() y, si la respuesta
// no sirve (p. ej. JSON inválido), lo marca con markTraceFailed().
// Registrar nunca rompe la corrección: si falla la escritura, solo se loguea.
//
// 27-sep-2026: los parámetros de generación (razonamiento extendido, esfuerzo,
// temperatura) se traducen según lo que acepta cada modelo
// (resolveGenerationParams en src/lib/models.ts): Opus 4.8, Sonnet 5 y Opus 5
// rechazan la temperatura, y el razonamiento se pide distinto en Haiku.
//
// 27-sep-2026 (tarde): además de Anthropic, OpenAI (API Responses) y Google
// (Gemini). Quien llama sigue armando el mensaje con bloques de Anthropic
// (pauta y examen como image/document + texto); acá se traducen al formato de
// cada proveedor y la respuesta vuelve a una forma común (ProviderResponse),
// así el registro, el costo y el Grader no cambian según el proveedor.

// 05-nov-2026: "Laboratorio" = pruebas de prompts de transcripción (/admin/laboratorio),
// separadas del Agente de Ingesta de las correcciones.
export type AgentRole = "Grader" | "Pauta" | "Ingesta" | "Laboratorio";

export type TraceStatus = "ok" | "error" | "json_invalido" | "sin_resultado" | "truncado" | "rechazado";

export interface LlmRunInput {
    agentRole: AgentRole;
    model: string;
    thinking?: ThinkingMode;
    effort?: Effort | null;
    temperature?: number | null;
    maxTokens: number;
    system: string;
    // Texto de instrucciones que se envía (los archivos adjuntos no se guardan).
    userPrompt: string;
    // Mensaje completo: archivos adjuntos (pauta, examen) + el texto de instrucciones.
    content: Anthropic.ContentBlockParam[];
    assessmentId?: string | null;
    submissionId?: string | null;
    routingPolicyId?: string | null;
    // 05-nov-2026: a quién se atribuye el costo. Sin esto, el del dueño del curso
    // de la evaluación (writeTrace); el laboratorio lo atribuye a quien lo corre.
    professorId?: string | null;
    // 18-oct-2026: "high" pide a Gemini leer los adjuntos en resolución alta
    // (MEDIA_RESOLUTION_HIGH): más tokens de entrada, mejor lectura de la letra
    // manuscrita (VARIACION_TRANSCRIPCION.md). Los otros proveedores lo ignoran.
    mediaResolution?: "high";
    // 31-oct-2026: razonamiento mínimo para tareas de copia (Agente de Ingesta).
    minimalThinking?: boolean;
    // 18-oct-2026: herramientas que el modelo puede llamar (ciclo de toolLoop.ts).
    // Solo con modelos de Gemini, que es el adaptador que existe; con otro
    // proveedor la llamada se hace sin herramientas y el registro lo anota.
    tools?: LlmTools;
    // 07-nov-2026: reintento ante fallas pasajeras (llmRetry.ts). Por defecto
    // DEFAULT_RETRY; false lo apaga (p. ej. el botón "Probar" de un modelo).
    retry?: Partial<RetryOptions> | false;
}

export interface LlmTools {
    definitions: GradingTool[];
    run: (name: string, args: unknown) => Record<string, unknown>;
    maxSteps?: number;
}

// Una llamada a herramienta, como queda en EvaluationTrace.toolCalls.
export interface ToolCallLog {
    turno: number;
    nombre: string;
    argumentos: unknown;
    resultado: Record<string, unknown>;
}

export interface LlmRunResult {
    text: string;
    thinking: string;
    traceId: string | null;
    // Modelo que respondió: el pedido, o el de respaldo si el pedido declinó.
    modelUsed: string;
    promptTokens: number;
    completionTokens: number;
    cacheCreationTokens: number;
    cacheReadTokens: number;
    executionTimeMs: number;
    // Lo que efectivamente se envió al modelo.
    effective: { thinking: ThinkingMode; effort: Effort | null; temperature: number | null };
    // La respuesta se cortó al llegar a maxTokens (el registro queda como "truncado").
    truncated?: boolean;
    // Llamadas a herramientas en esta ejecución (vacío si no hubo).
    toolCalls?: ToolCallLog[];
}

// Forma común de la respuesta, venga del proveedor que venga.
interface ProviderResponse {
    text: string;
    // Resumen del razonamiento extendido, si el modelo lo devolvió.
    thinking: string;
    outcome: "ok" | "rechazado" | "truncado";
    refusalDetail: string | null;
    // Modelo de respaldo que respondió, si el pedido declinó (null si no hubo respaldo).
    servedBy: string | null;
    // Mismo criterio en los tres proveedores: promptTokens es la entrada que se
    // cobra a precio completo (sin la caché) y completionTokens incluye el razonamiento.
    usage: { promptTokens: number; completionTokens: number; cacheCreationTokens: number; cacheReadTokens: number };
    // Ciclo de herramientas: cada llamada y una nota para el registro.
    toolCalls?: ToolCallLog[];
    toolNote?: string;
    // Datos del proveedor para el registro (versión que respondió, tokens de razonamiento).
    providerNote?: string;
}

type GenerationParams = ReturnType<typeof resolveGenerationParams>;

let anthropicClient: Anthropic | null = null;
let openaiClient: OpenAI | null = null;
let googleClient: GoogleGenAI | null = null;

function requireKey(provider: Provider): string {
    const envKey = PROVIDERS[provider].envKey;
    const key = process.env[envKey]?.trim();
    if (!key) throw new Error(`Falta ${envKey} en el archivo .env para usar modelos de ${PROVIDERS[provider].label}.`);
    return key;
}

// 07-nov-2026: maxRetries 0 porque el reintento lo hace runLlm (llmRetry.ts),
// igual para todos los proveedores; con los dos se multiplicarían los intentos.
function getAnthropic(): Anthropic {
    if (!anthropicClient) anthropicClient = new Anthropic({ apiKey: requireKey("anthropic"), maxRetries: 0 });
    return anthropicClient;
}

function getOpenAI(): OpenAI {
    if (!openaiClient) openaiClient = new OpenAI({ apiKey: requireKey("openai"), maxRetries: 0 });
    return openaiClient;
}

function getGoogle(): GoogleGenAI {
    if (!googleClient) googleClient = new GoogleGenAI({ apiKey: requireKey("google") });
    return googleClient;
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

function callModel(input: LlmRunInput, params: GenerationParams): Promise<ProviderResponse> {
    const provider = getModel(input.model)?.provider ?? "anthropic";
    if (provider === "openai") return callOpenAI(input, params);
    if (provider === "google") return input.tools ? callGoogleWithTools(input, params, input.tools) : callGoogle(input, params);
    if (provider === "bedrock") return callBedrock(input, params);
    return callAnthropic(input, params);
}

// ── Amazon Bedrock (API Converse) ────────────────────────────────────────────
// 06-nov-2026: modelos que el ADMIN agrega en /admin/modelos. Autenticación con
// la clave de API de Bedrock (BEDROCK_API_KEY) como Bearer, sin el SDK de AWS.
// Los adjuntos se traducen según la ficha del modelo (toBedrockContent); el
// máximo de salida se ajusta al del modelo, que Bedrock valida estricto.

async function callBedrock(input: LlmRunInput, params: GenerationParams): Promise<ProviderResponse> {
    const model = getModel(input.model) as ModelInfo;
    const info = model.bedrock;
    if (!info) throw new Error(`${model.label} no tiene ficha de Bedrock.`);
    const apiKey = requireKey("bedrock");
    const content = toBedrockContent(input.content, info, model.label);
    const maxTokens = Math.min(input.maxTokens, info.maxOutputTokens);
    const capNote = maxTokens < input.maxTokens ? `Máximo de salida ajustado a ${maxTokens} tokens (límite de ${model.label}).` : null;
    const temperature = params.temperature ?? undefined;
    const providerNote = [`Bedrock: ${info.modelId} en ${info.region}.`, capNote].filter(Boolean).join(" ");

    if (input.tools && info.supportsTools) {
        const session = createBedrockToolSession({ apiKey, region: info.region, model: info.modelId, system: input.system, content, tools: input.tools.definitions, maxTokens, temperature });
        const loop = await runToolLoop({ session, runTool: input.tools.run, maxSteps: input.tools.maxSteps ?? DEFAULT_MAX_TOOL_STEPS });
        const toolCalls: ToolCallLog[] = loop.steps.flatMap((step, i) =>
            step.results.map((r) => ({ turno: i + 1, nombre: r.call.name, argumentos: r.call.args, resultado: r.result })),
        );
        return {
            text: loop.text,
            thinking: "",
            outcome: loop.finish,
            refusalDetail: loop.finish === "rechazado" ? "bloqueado por Bedrock (guardrail o filtro de contenido)" : null,
            servedBy: null,
            usage: { promptTokens: loop.usage.promptTokens, completionTokens: loop.usage.completionTokens, cacheCreationTokens: 0, cacheReadTokens: 0 },
            toolCalls,
            toolNote: `Herramientas: ${loop.toolCallCount} ${loop.toolCallCount === 1 ? "llamada" : "llamadas"} en ${loop.turns} turnos del modelo.`
                + (loop.stoppedBy === "max_pasos" ? " Se cortó por el tope de pasos." : ""),
            providerNote,
        };
    }

    const r = await converse({ apiKey, region: info.region, model: info.modelId, system: input.system, content, maxTokens, temperature });
    return {
        text: r.text,
        thinking: r.thinking,
        outcome: r.finish,
        refusalDetail: r.finish === "rechazado" ? `stopReason: ${r.stopReason}` : null,
        servedBy: null,
        usage: r.usage,
        providerNote,
    };
}

// ── Anthropic ────────────────────────────────────────────────────────────────

function fromAnthropic(
    content: Array<{ type: string; text?: string; thinking?: string }>,
    stopReason: string | null,
    refusalCategory: string | null,
    servedBy: string | null,
    usage: { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null },
): ProviderResponse {
    return {
        // Solo el texto; el razonamiento extendido llega en bloques "thinking" aparte.
        text: content.flatMap((b) => (b.type === "text" && b.text ? [b.text] : [])).join("\n"),
        thinking: content.flatMap((b) => (b.type === "thinking" && b.thinking ? [b.thinking] : [])).join("\n"),
        outcome: stopReason === "refusal" ? "rechazado" : stopReason === "max_tokens" ? "truncado" : "ok",
        refusalDetail: refusalCategory ? `categoría: ${refusalCategory}` : null,
        servedBy,
        usage: {
            promptTokens: usage.input_tokens,
            completionTokens: usage.output_tokens,
            cacheCreationTokens: usage.cache_creation_input_tokens ?? 0,
            cacheReadTokens: usage.cache_read_input_tokens ?? 0,
        },
    };
}

async function callAnthropic(input: LlmRunInput, params: GenerationParams): Promise<ProviderResponse> {
    const base = {
        model: input.model,
        max_tokens: input.maxTokens,
        system: input.system,
        messages: [{ role: "user" as const, content: input.content }],
        ...(params.thinking ? { thinking: params.thinking } : {}),
        ...(params.output_config ? { output_config: params.output_config } : {}),
        ...(params.temperature != null ? { temperature: params.temperature } : {}),
    };

    // Modelos con respaldo ante rechazos (p. ej. Opus 5): si el modelo declina
    // la solicitud, la API la vuelve a ejecutar con el modelo de respaldo en la
    // misma llamada. Se usa la forma con el modelo fijo porque el SDK instalado
    // (0.105) no tipa `fallbacks: "default"`, que Anthropic recomienda para Opus 5.
    const fallbackModel = getModel(input.model)?.refusalFallback;
    if (fallbackModel) {
        const response = await getAnthropic().beta.messages.create({
            ...base,
            betas: ["server-side-fallback-2026-06-01"],
            fallbacks: [{ model: fallbackModel }],
        });
        // Señal de que respondió el respaldo: una entrada "fallback_message" en usage.iterations.
        let servedBy: string | null = null;
        for (const iteration of response.usage.iterations ?? []) {
            if (iteration.type === "fallback_message") servedBy = iteration.model;
        }
        return fromAnthropic(response.content, response.stop_reason, response.stop_details?.category ?? null, servedBy, response.usage);
    }

    const response = await getAnthropic().messages.create(base);
    return fromAnthropic(response.content, response.stop_reason, response.stop_details?.category ?? null, null, response.usage);
}

// ── OpenAI (API Responses) ───────────────────────────────────────────────────
// Los adjuntos se traducen desde los bloques de Anthropic: el PDF va como
// input_file (OpenAI extrae el texto y las imágenes de cada página, sirve con
// escaneos) y la imagen como input_image. store: false para que OpenAI no
// guarde la respuesta (lleva datos de alumnos).

function toOpenAIContent(blocks: Anthropic.ContentBlockParam[]): OpenAI.Responses.ResponseInputContent[] {
    let fileIndex = 0;
    return blocks.flatMap((block): OpenAI.Responses.ResponseInputContent[] => {
        if (block.type === "text") return [{ type: "input_text", text: block.text }];
        if (block.type === "image" && block.source.type === "base64") {
            return [{ type: "input_image", detail: "high", image_url: `data:${block.source.media_type};base64,${block.source.data}` }];
        }
        if (block.type === "document" && block.source.type === "base64") {
            fileIndex += 1;
            return [{ type: "input_file", filename: `adjunto-${fileIndex}.pdf`, file_data: `data:application/pdf;base64,${block.source.data}` }];
        }
        throw new Error(`Tipo de adjunto no soportado para OpenAI: ${block.type}`);
    });
}

async function callOpenAI(input: LlmRunInput, params: GenerationParams): Promise<ProviderResponse> {
    const response = await getOpenAI().responses.create({
        model: input.model,
        instructions: input.system,
        input: [{ role: "user", content: toOpenAIContent(input.content) }],
        max_output_tokens: input.maxTokens,
        store: false,
        ...(params.reasoning ? { reasoning: params.reasoning } : {}),
    });

    let refusal: string | null = null;
    const summaries: string[] = [];
    for (const item of response.output) {
        if (item.type === "reasoning") summaries.push(...item.summary.map((s) => s.text));
        if (item.type === "message") {
            for (const part of item.content) if (part.type === "refusal") refusal = part.refusal;
        }
    }
    const incomplete = response.status === "incomplete" ? response.incomplete_details?.reason ?? null : null;
    const cached = response.usage?.input_tokens_details?.cached_tokens ?? 0;
    const cacheWrite = response.usage?.input_tokens_details?.cache_write_tokens ?? 0;
    return {
        text: response.output_text,
        thinking: summaries.join("\n"),
        outcome: refusal || incomplete === "content_filter" ? "rechazado" : incomplete === "max_output_tokens" ? "truncado" : "ok",
        refusalDetail: refusal ?? (incomplete === "content_filter" ? "filtro de contenido" : null),
        servedBy: null,
        usage: {
            promptTokens: Math.max(0, (response.usage?.input_tokens ?? 0) - cached - cacheWrite),
            completionTokens: response.usage?.output_tokens ?? 0,
            cacheCreationTokens: cacheWrite,
            cacheReadTokens: cached,
        },
    };
}

// ── Google (Gemini API) ──────────────────────────────────────────────────────
// Los adjuntos van como inlineData (PDF o imagen, también escaneados). La API
// gratuita de Gemini puede usar lo enviado para mejorar sus productos: con
// exámenes de alumnos hay que usar una clave con facturación activada.

function toGeminiParts(blocks: Anthropic.ContentBlockParam[]): Part[] {
    return blocks.map((block): Part => {
        if (block.type === "text") return { text: block.text };
        if ((block.type === "image" || block.type === "document") && block.source.type === "base64") {
            return { inlineData: { mimeType: block.source.media_type, data: block.source.data } };
        }
        throw new Error(`Tipo de adjunto no soportado para Gemini: ${block.type}`);
    });
}

// Configuración común de una llamada a Gemini (también la del ciclo de herramientas).
function googleConfig(input: LlmRunInput, params: GenerationParams): GenerateContentConfig {
    return {
        systemInstruction: input.system,
        maxOutputTokens: input.maxTokens,
        ...(input.mediaResolution === "high" ? { mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH } : {}),
        ...(params.thinkingConfig
            ? {
                  thinkingConfig: {
                      includeThoughts: params.thinkingConfig.includeThoughts,
                      ...(params.thinkingConfig.thinkingLevel
                          ? { thinkingLevel: ThinkingLevel[params.thinkingConfig.thinkingLevel] }
                          : {}),
                  },
              }
            : {}),
    };
}

async function callGoogle(input: LlmRunInput, params: GenerationParams): Promise<ProviderResponse> {
    const response = await getGoogle().models.generateContent({
        model: input.model,
        contents: [{ role: "user", parts: toGeminiParts(input.content) }],
        config: googleConfig(input, params),
    });

    const candidate = response.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const finish = candidate?.finishReason ?? null;
    const blocked = response.promptFeedback?.blockReason ?? null;
    const refused = !!blocked || finish === FinishReason.SAFETY || finish === FinishReason.PROHIBITED_CONTENT || finish === FinishReason.BLOCKLIST;
    const usage = response.usageMetadata;
    const cached = usage?.cachedContentTokenCount ?? 0;
    return {
        // 31-oct-2026: un identificador puede atenderlo otro modelo (3.5 Flash → 3.6 Flash).
        providerNote: `Versión que respondió: ${response.modelVersion ?? "sin dato"}. Razonamiento: ${usage?.thoughtsTokenCount ?? 0} tokens.`,
        text: parts.flatMap((p) => (p.text && !p.thought ? [p.text] : [])).join(""),
        thinking: parts.flatMap((p) => (p.text && p.thought ? [p.text] : [])).join("\n"),
        outcome: refused ? "rechazado" : finish === FinishReason.MAX_TOKENS ? "truncado" : "ok",
        refusalDetail: blocked ? `bloqueado: ${blocked}` : refused ? `motivo: ${finish}` : null,
        servedBy: null,
        usage: {
            promptTokens: Math.max(0, (usage?.promptTokenCount ?? 0) - cached),
            completionTokens: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
            cacheCreationTokens: 0,
            cacheReadTokens: cached,
        },
    };
}

// 18-oct-2026: la misma llamada, pero el modelo puede pedir herramientas; la app
// las ejecuta y le devuelve los resultados hasta que entrega su respuesta final
// (toolLoop.ts). Los tokens son la suma de todos los turnos.
async function callGoogleWithTools(input: LlmRunInput, params: GenerationParams, tools: LlmTools): Promise<ProviderResponse> {
    const config = googleConfig(input, params);
    const session = createGeminiToolSession({
        client: getGoogle(),
        model: input.model,
        system: input.system,
        parts: toGeminiParts(input.content),
        tools: tools.definitions,
        maxOutputTokens: input.maxTokens,
        config: { mediaResolution: config.mediaResolution, thinkingConfig: config.thinkingConfig },
    });
    const loop = await runToolLoop({ session, runTool: tools.run, maxSteps: tools.maxSteps ?? DEFAULT_MAX_TOOL_STEPS });
    const toolCalls: ToolCallLog[] = loop.steps.flatMap((step, i) =>
        step.results.map((r) => ({ turno: i + 1, nombre: r.call.name, argumentos: r.call.args, resultado: r.result })),
    );
    const names = [...new Set(toolCalls.map((c) => c.nombre))];
    const plural = loop.toolCallCount === 1 ? "llamada" : "llamadas";
    return {
        text: loop.text,
        thinking: "",
        outcome: loop.finish,
        refusalDetail: loop.finish === "rechazado" ? "bloqueado durante el ciclo de herramientas" : null,
        servedBy: null,
        usage: { promptTokens: loop.usage.promptTokens, completionTokens: loop.usage.completionTokens, cacheCreationTokens: 0, cacheReadTokens: 0 },
        toolCalls,
        toolNote: `Herramientas: ${loop.toolCallCount} ${plural} en ${loop.turns} turnos del modelo${names.length ? ` (${names.join(", ")})` : ""}.`
            + (loop.stoppedBy === "max_pasos" ? " Se cortó por el tope de pasos." : ""),
    };
}

export async function runLlm(input: LlmRunInput): Promise<LlmRunResult> {
    // 06-nov-2026: los modelos de Bedrock viven en la base.
    await ensureModelCatalog();
    const params = resolveGenerationParams(input.model, {
        thinking: input.thinking ?? "off",
        effort: input.effort ?? null,
        temperature: input.temperature ?? null,
        maxTokens: input.maxTokens,
        minimalThinking: input.minimalThinking,
    });
    const isGoogle = getModel(input.model)?.provider === "google";
    const runNotes = [
        ...params.notes,
        ...(input.mediaResolution === "high" && isGoogle ? ["Adjuntos leídos en resolución alta."] : []),
        ...(input.tools && !supportsToolLoop(input.model) ? [`${modelLabel(input.model)} no tiene adaptador de herramientas: se llamó sin ellas.`] : []),
    ];
    const base = {
        agentRole: input.agentRole,
        modelUsed: input.model,
        temperature: params.effective.temperature,
        maxTokens: input.maxTokens,
        thinkingMode: params.effective.thinking,
        effort: params.effective.effort,
        notes: runNotes.length > 0 ? runNotes.join(" ") : null,
        systemPrompt: input.system,
        userPrompt: input.userPrompt,
        assessmentId: input.assessmentId ?? null,
        submissionId: input.submissionId ?? null,
        routingPolicyId: input.routingPolicyId ?? null,
        ...(input.professorId ? { professorId: input.professorId } : {}),
    };
    const start = Date.now();

    // 07-nov-2026: una sola fila en el registro por llamada lógica; los
    // reintentos quedan anotados en la nota (cuántos, por qué y cuánto se esperó).
    // El tiempo registrado incluye las esperas.
    let response: ProviderResponse;
    let retries: RetryLog[] = [];
    try {
        if (input.retry === false) {
            response = await callModel(input, params);
        } else {
            let failedLog: RetryLog[] = [];
            try {
                const out = await withRetry(() => callModel(input, params), input.retry ?? {}, {
                    onGiveUp: (log) => { failedLog = log; },
                });
                response = out.value;
                retries = out.retries;
            } catch (e) {
                retries = failedLog;
                throw e;
            }
        }
    } catch (e) {
        const note = retryNote(retries, false);
        await writeTrace({
            ...base,
            ...(note ? { notes: [base.notes, `Reintentos: ${note}`].filter(Boolean).join(" ") } : {}),
            status: "error",
            errorMessage: e instanceof Error ? e.message : String(e),
            executionTimeMs: Date.now() - start,
        });
        throw e;
    }

    const executionTimeMs = Date.now() - start;
    const { text, thinking, usage } = response;
    const retryText = retryNote(retries, true);

    let status: TraceStatus = "ok";
    let errorMessage: string | null = null;
    if (response.outcome === "rechazado") {
        status = "rechazado";
        errorMessage = `El modelo rechazó la solicitud${response.refusalDetail ? ` (${response.refusalDetail})` : ""}.`;
    } else if (response.outcome === "truncado") {
        status = "truncado";
        errorMessage = `La respuesta se cortó al llegar al máximo de ${input.maxTokens} tokens.`;
    }

    // Si el modelo pedido declinó y respondió el de respaldo, el registro guarda
    // el que realmente respondió (se cobra a su tarifa).
    const servedBy = response.servedBy && response.servedBy !== input.model ? response.servedBy : null;
    const notes = [
        ...runNotes,
        ...(servedBy ? [`${modelLabel(input.model)} declinó la solicitud; respondió ${modelLabel(servedBy)} (respaldo).`] : []),
        ...(retryText ? [`Reintentos: ${retryText}`] : []),
        ...(response.toolNote ? [response.toolNote] : []),
        ...(response.providerNote ? [response.providerNote] : []),
    ];

    const traceId = await writeTrace({
        ...base,
        ...usage,
        modelUsed: servedBy ?? input.model,
        notes: notes.length > 0 ? notes.join(" ") : null,
        status,
        errorMessage,
        rawResponse: text,
        thinking: thinking || null,
        ...(response.toolCalls ? { toolCalls: response.toolCalls as unknown as Prisma.InputJsonValue } : {}),
        executionTimeMs,
    });

    if (status === "rechazado") throw new Error(errorMessage ?? "El modelo rechazó la solicitud.");

    return {
        text,
        thinking,
        traceId,
        modelUsed: servedBy ?? input.model,
        ...usage,
        executionTimeMs,
        effective: params.effective,
        truncated: status === "truncado",
        toolCalls: response.toolCalls ?? [],
    };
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
