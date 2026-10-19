// 11-oct-2026: adaptador de Gemini para el ciclo de herramientas (toolLoop.ts).
//
// Probado contra la API real en el benchmark del 11 y 12-oct-2026 (11 llamadas
// a herramientas en 8 correcciones). Desde el 18-oct lo usa runLlm() con el
// mismo cliente y configuración que una llamada normal (input.client/config).
//
// Detalle de Gemini 3: la respuesta del modelo trae "firmas de pensamiento"
// dentro de sus partes, y la API exige devolverlas intactas en el turno
// siguiente. Por eso el historial guarda el `content` del modelo tal como
// llegó, sin reconstruirlo.
import { FinishReason, GoogleGenAI, ThinkingLevel, type Content, type GenerateContentConfig, type Part } from "@google/genai";
import type { GradingTool } from "@/lib/gradingTools";
import type { ModelTurn, ToolResult, ToolSession } from "@/lib/toolLoop";

export interface GeminiToolSessionInput {
    // Uno de los dos: un cliente ya creado (runLlm) o la clave para crear uno.
    client?: GoogleGenAI;
    apiKey?: string;
    // Configuración base (razonamiento, resolución de adjuntos); el adaptador
    // agrega las instrucciones del sistema, el máximo de tokens y las herramientas.
    config?: GenerateContentConfig;
    model: string;
    system: string;
    // Mensaje inicial: adjuntos (pauta, examen o su transcripción) y el texto de instrucciones.
    parts: Part[];
    tools: GradingTool[];
    maxOutputTokens: number;
    thinkingLevel?: "low" | "medium" | "high";
}

export function createGeminiToolSession(input: GeminiToolSessionInput): ToolSession {
    const client = input.client ?? new GoogleGenAI({ apiKey: input.apiKey });
    const contents: Content[] = [{ role: "user", parts: input.parts }];

    return {
        async next(results: ToolResult[] | null): Promise<ModelTurn> {
            if (results) {
                contents.push({
                    role: "user",
                    parts: results.map((r): Part => ({
                        functionResponse: { name: r.call.name, response: r.result, ...(r.call.id ? { id: r.call.id } : {}) },
                    })),
                });
            }
            const response = await client.models.generateContent({
                model: input.model,
                contents,
                config: {
                    ...input.config,
                    systemInstruction: input.system,
                    maxOutputTokens: input.maxOutputTokens,
                    tools: [{
                        functionDeclarations: input.tools.map((t) => ({
                            name: t.name,
                            description: t.description,
                            parametersJsonSchema: t.parameters,
                        })),
                    }],
                    ...(input.thinkingLevel
                        ? { thinkingConfig: { thinkingLevel: ThinkingLevel[input.thinkingLevel.toUpperCase() as "LOW" | "MEDIUM" | "HIGH"] } }
                        : {}),
                },
            });

            const candidate = response.candidates?.[0];
            const content = candidate?.content;
            const reason = candidate?.finishReason;
            const refused = !!response.promptFeedback?.blockReason
                || reason === FinishReason.SAFETY || reason === FinishReason.PROHIBITED_CONTENT || reason === FinishReason.BLOCKLIST;
            // Se conserva el turno del modelo tal cual (incluye las firmas de pensamiento).
            if (content) contents.push(content);
            const parts = content?.parts ?? [];
            const usage = response.usageMetadata;
            return {
                text: parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join(""),
                toolCalls: parts
                    .filter((p) => p.functionCall?.name)
                    .map((p) => ({ id: p.functionCall!.id, name: p.functionCall!.name!, args: p.functionCall!.args ?? {} })),
                usage: {
                    promptTokens: usage?.promptTokenCount ?? 0,
                    completionTokens: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
                },
                finish: refused ? "rechazado" : reason === FinishReason.MAX_TOKENS ? "truncado" : "ok",
            };
        },
    };
}
