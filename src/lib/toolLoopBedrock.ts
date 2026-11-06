// 12-oct-2026: adaptador de Amazon Bedrock (API Converse) para el ciclo de
// herramientas (toolLoop.ts). Da acceso, con una sola clave, a los modelos de
// Amazon (Nova), Meta (Llama), Google (Gemma), Qwen, DeepSeek y Mistral.
//
// Estado: experimental. 06-nov-2026: conectado a runLlm() (llmRun.ts) para los
// modelos de Bedrock que el ADMIN agrega en /admin/modelos: llamada simple
// (converse) y ciclo de herramientas (createBedrockToolSession).
//
// Autenticación: clave de API de Bedrock (BEDROCK_API_KEY) como "Bearer". No
// usa el SDK de AWS: la API Converse es un POST simple, y así no se agrega una
// dependencia para un experimento.
//
// La API Converse tiene el mismo formato para todos los modelos, pero no todos
// aceptan herramientas ni imágenes: si un modelo no las soporta, Bedrock
// responde 400 y el error sube tal cual.
import type Anthropic from "@anthropic-ai/sdk";
import type { GradingTool } from "@/lib/gradingTools";
import type { BedrockInfo } from "@/lib/models";
import type { ModelTurn, ToolResult, ToolSession } from "@/lib/toolLoop";

// Bloques de contenido de la API Converse que usa este adaptador.
export type BedrockContentBlock =
    | { text: string }
    | { image: { format: "png" | "jpeg" | "webp" | "gif"; source: { bytes: string } } } // bytes en base64
    | { document: { format: "pdf"; name: string; source: { bytes: string } } }
    | { reasoningContent: { reasoningText?: { text: string } } }
    | { toolUse: { toolUseId: string; name: string; input: unknown } }
    | { toolResult: { toolUseId: string; content: Array<{ json: unknown } | { text: string }>; status?: "success" | "error" } };

interface BedrockMessage {
    role: "user" | "assistant";
    content: BedrockContentBlock[];
}

interface ConverseResponse {
    output?: { message?: BedrockMessage };
    stopReason?: string;
    usage?: { inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number; cacheWriteInputTokens?: number };
    message?: string;
    Message?: string;
}

/**
 * Bloques de Anthropic (los que arma la app) → bloques de Converse. Lanza un
 * Error claro si el modelo no acepta el tipo de adjunto, según lo que se
 * declaró al agregarlo.
 */
export function toBedrockContent(blocks: Anthropic.ContentBlockParam[], info: BedrockInfo, label: string): BedrockContentBlock[] {
    let docIndex = 0;
    return blocks.map((block): BedrockContentBlock => {
        if (block.type === "text") return { text: block.text };
        if (block.type === "image" && block.source.type === "base64") {
            if (!info.supportsImages) throw new Error(`${label} no acepta imágenes (según su ficha en /admin/modelos).`);
            const format = block.source.media_type.replace("image/", "") as "png" | "jpeg" | "webp" | "gif";
            return { image: { format, source: { bytes: block.source.data } } };
        }
        if (block.type === "document" && block.source.type === "base64") {
            if (info.documentMode === "no") {
                throw new Error(`${label} no acepta PDF (según su ficha en /admin/modelos): sube la pauta y el examen como imagen, o usa otro modelo.`);
            }
            docIndex += 1;
            // Nombre: solo letras, números, espacios simples, guiones y paréntesis.
            return { document: { format: "pdf", name: `adjunto-${docIndex}`, source: { bytes: block.source.data } } };
        }
        throw new Error(`Tipo de adjunto no soportado para Bedrock: ${block.type}`);
    });
}

/** stopReason de Converse → cómo terminó la respuesta. */
export function bedrockFinish(stopReason: string | undefined): "ok" | "truncado" | "rechazado" {
    if (stopReason === "max_tokens") return "truncado";
    if (stopReason === "guardrail_intervened" || stopReason === "content_filtered") return "rechazado";
    return "ok";
}

function converseUrl(region: string, model: string) {
    return `https://bedrock-runtime.${region}.amazonaws.com/model/${encodeURIComponent(model)}/converse`;
}

export interface ConverseInput {
    apiKey: string;
    region: string;
    model: string;
    system: string;
    content: BedrockContentBlock[];
    maxTokens: number;
    temperature?: number;
    fetchImpl?: typeof fetch;
}

export interface ConverseResult {
    text: string;
    thinking: string;
    finish: "ok" | "truncado" | "rechazado";
    stopReason: string | null;
    usage: { promptTokens: number; completionTokens: number; cacheReadTokens: number; cacheCreationTokens: number };
}

/** Error de Bedrock con una pista en español para los casos típicos de configuración. */
export function bedrockErrorMessage(status: number, raw: string | undefined): string {
    const msg = raw ?? "error sin detalle";
    let hint = "";
    if (/token has expired/i.test(msg)) hint = " La clave de API de Bedrock venció (las de corto plazo duran como máximo 12 horas): crea una nueva en la consola de Bedrock → API keys y reemplaza BEDROCK_API_KEY en el .env (y en Vercel); luego reinicia el servidor.";
    else if (/on-demand throughput/i.test(msg)) hint = " Este modelo no se puede llamar directo: usa el id del perfil de inferencia (con prefijo us., eu. o global.).";
    else if (/don't have access|not authorized|access denied/i.test(msg)) hint = " La cuenta no tiene acceso a este modelo en esta región: pídelo en Bedrock → Model access, o revisa los permisos de la clave.";
    else if (/model identifier is invalid|could not resolve the foundation model/i.test(msg)) hint = " El id del modelo no existe en esta región: revísalo en el catálogo de Bedrock.";
    else if (status === 403 && /invalid|signature|bearer/i.test(msg)) hint = " La clave de API de Bedrock no es válida: revisa BEDROCK_API_KEY.";
    return `Bedrock ${status}: ${msg}.${hint}`.replace("..", ".");
}

/** Una llamada simple (sin herramientas) a la API Converse. */
export async function converse(input: ConverseInput): Promise<ConverseResult> {
    const doFetch = input.fetchImpl ?? fetch;
    const response = await doFetch(converseUrl(input.region, input.model), {
        method: "POST",
        headers: { Authorization: `Bearer ${input.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
            messages: [{ role: "user", content: input.content }],
            system: [{ text: input.system }],
            inferenceConfig: { maxTokens: input.maxTokens, ...(input.temperature !== undefined ? { temperature: input.temperature } : {}) },
        }),
    });
    const data = (await response.json().catch(() => ({}))) as ConverseResponse;
    if (!response.ok) throw new Error(bedrockErrorMessage(response.status, data.message ?? data.Message));
    const blocks = data.output?.message?.content ?? [];
    return {
        text: blocks.map((b) => ("text" in b ? b.text : "")).join(""),
        thinking: blocks.map((b) => ("reasoningContent" in b ? b.reasoningContent.reasoningText?.text ?? "" : "")).join("\n").trim(),
        finish: bedrockFinish(data.stopReason),
        stopReason: data.stopReason ?? null,
        usage: {
            promptTokens: data.usage?.inputTokens ?? 0,
            completionTokens: data.usage?.outputTokens ?? 0,
            cacheReadTokens: data.usage?.cacheReadInputTokens ?? 0,
            cacheCreationTokens: data.usage?.cacheWriteInputTokens ?? 0,
        },
    };
}

export interface BedrockToolSessionInput {
    apiKey: string;
    region: string;
    // Id del modelo o del perfil de inferencia, p. ej. "us.meta.llama4-maverick-17b-instruct-v1:0".
    model: string;
    system: string;
    content: BedrockContentBlock[];
    // Lista vacía = sin herramientas (algunos modelos no las aceptan).
    tools: GradingTool[];
    maxTokens: number;
    temperature?: number;
    // Para los tests: reemplaza a fetch.
    fetchImpl?: typeof fetch;
}

export function createBedrockToolSession(input: BedrockToolSessionInput): ToolSession {
    const doFetch = input.fetchImpl ?? fetch;
    const url = converseUrl(input.region, input.model);
    const messages: BedrockMessage[] = [{ role: "user", content: input.content }];

    return {
        async next(results: ToolResult[] | null): Promise<ModelTurn> {
            if (results) {
                messages.push({
                    role: "user",
                    content: results.map((r): BedrockContentBlock => ({
                        toolResult: {
                            toolUseId: r.call.id ?? "",
                            content: [{ json: r.result }],
                            status: "error" in r.result ? "error" : "success",
                        },
                    })),
                });
            }
            const response = await doFetch(url, {
                method: "POST",
                headers: { Authorization: `Bearer ${input.apiKey}`, "Content-Type": "application/json" },
                body: JSON.stringify({
                    messages,
                    system: [{ text: input.system }],
                    inferenceConfig: {
                        maxTokens: input.maxTokens,
                        ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
                    },
                    ...(input.tools.length > 0
                        ? {
                              toolConfig: {
                                  tools: input.tools.map((t) => ({
                                      toolSpec: { name: t.name, description: t.description, inputSchema: { json: t.parameters } },
                                  })),
                              },
                          }
                        : {}),
                }),
            });
            const data = (await response.json().catch(() => ({}))) as ConverseResponse;
            if (!response.ok) {
                throw new Error(bedrockErrorMessage(response.status, data.message ?? data.Message));
            }
            const message = data.output?.message;
            // El turno del modelo se guarda tal cual: los toolResult del turno
            // siguiente deben responder a los toolUse de este.
            if (message) messages.push(message);
            const blocks = message?.content ?? [];
            const finish = bedrockFinish(data.stopReason);
            return {
                ...(finish !== "ok" ? { finish } : {}),
                text: blocks.map((b) => ("text" in b ? b.text : "")).join(""),
                toolCalls: blocks.flatMap((b) => ("toolUse" in b ? [{ id: b.toolUse.toolUseId, name: b.toolUse.name, args: b.toolUse.input }] : [])),
                usage: { promptTokens: data.usage?.inputTokens ?? 0, completionTokens: data.usage?.outputTokens ?? 0 },
            };
        },
    };
}
