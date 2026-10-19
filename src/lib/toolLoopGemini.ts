// 11-oct-2026: adaptador de Gemini para el ciclo de herramientas (toolLoop.ts).
//
// Estado: experimental y SIN PROBAR contra la API real (se escribió sin gastar;
// solo pasa la verificación de tipos). Antes de usarlo hay que correr una
// llamada real y confirmar que el modelo recibe los resultados de las
// herramientas.
//
// Detalle de Gemini 3: la respuesta del modelo trae "firmas de pensamiento"
// dentro de sus partes, y la API exige devolverlas intactas en el turno
// siguiente. Por eso el historial guarda el `content` del modelo tal como
// llegó, sin reconstruirlo.
import { GoogleGenAI, ThinkingLevel, type Content, type Part } from "@google/genai";
import type { GradingTool } from "@/lib/gradingTools";
import type { ModelTurn, ToolResult, ToolSession } from "@/lib/toolLoop";

export interface GeminiToolSessionInput {
    apiKey: string;
    model: string;
    system: string;
    // Mensaje inicial: adjuntos (pauta, examen o su transcripción) y el texto de instrucciones.
    parts: Part[];
    tools: GradingTool[];
    maxOutputTokens: number;
    thinkingLevel?: "low" | "medium" | "high";
}

export function createGeminiToolSession(input: GeminiToolSessionInput): ToolSession {
    const client = new GoogleGenAI({ apiKey: input.apiKey });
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

            const content = response.candidates?.[0]?.content;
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
            };
        },
    };
}
