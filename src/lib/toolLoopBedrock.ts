// 12-oct-2026: adaptador de Amazon Bedrock (API Converse) para el ciclo de
// herramientas (toolLoop.ts). Da acceso, con una sola clave, a los modelos de
// Amazon (Nova), Meta (Llama), Google (Gemma), Qwen, DeepSeek y Mistral.
//
// Estado: experimental. No lo usa todavía el flujo de corrección de la app.
//
// Autenticación: clave de API de Bedrock (BEDROCK_API_KEY) como "Bearer". No
// usa el SDK de AWS: la API Converse es un POST simple, y así no se agrega una
// dependencia para un experimento.
//
// La API Converse tiene el mismo formato para todos los modelos, pero no todos
// aceptan herramientas ni imágenes: si un modelo no las soporta, Bedrock
// responde 400 y el error sube tal cual.
import type { GradingTool } from "@/lib/gradingTools";
import type { ModelTurn, ToolResult, ToolSession } from "@/lib/toolLoop";

// Bloques de contenido de la API Converse que usa este adaptador.
export type BedrockContentBlock =
    | { text: string }
    | { image: { format: "png" | "jpeg" | "webp" | "gif"; source: { bytes: string } } } // bytes en base64
    | { toolUse: { toolUseId: string; name: string; input: unknown } }
    | { toolResult: { toolUseId: string; content: Array<{ json: unknown } | { text: string }>; status?: "success" | "error" } };

interface BedrockMessage {
    role: "user" | "assistant";
    content: BedrockContentBlock[];
}

interface ConverseResponse {
    output?: { message?: BedrockMessage };
    stopReason?: string;
    usage?: { inputTokens?: number; outputTokens?: number };
    message?: string;
    Message?: string;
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
    const url = `https://bedrock-runtime.${input.region}.amazonaws.com/model/${encodeURIComponent(input.model)}/converse`;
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
                throw new Error(`Bedrock ${response.status}: ${data.message ?? data.Message ?? "error sin detalle"}`);
            }
            const message = data.output?.message;
            // El turno del modelo se guarda tal cual: los toolResult del turno
            // siguiente deben responder a los toolUse de este.
            if (message) messages.push(message);
            const blocks = message?.content ?? [];
            return {
                text: blocks.map((b) => ("text" in b ? b.text : "")).join(""),
                toolCalls: blocks.flatMap((b) => ("toolUse" in b ? [{ id: b.toolUse.toolUseId, name: b.toolUse.name, args: b.toolUse.input }] : [])),
                usage: { promptTokens: data.usage?.inputTokens ?? 0, completionTokens: data.usage?.outputTokens ?? 0 },
            };
        },
    };
}
