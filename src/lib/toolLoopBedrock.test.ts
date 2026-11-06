import { describe, expect, it } from "vitest";
import { GRADING_TOOLS, runGradingTool } from "./gradingTools";
import { runToolLoop } from "./toolLoop";
import { bedrockErrorMessage, bedrockFinish, converse, createBedrockToolSession, toBedrockContent } from "./toolLoopBedrock";

// Bedrock simulado: responde lo que diga el guion y guarda cada solicitud.
function fakeBedrock(responses: Array<{ status?: number; body: unknown }>) {
    const requests: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    let i = 0;
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
        requests.push({ url: String(url), headers: init!.headers as Record<string, string>, body: JSON.parse(String(init!.body)) });
        const r = responses[i++];
        return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    return { fetchImpl, requests };
}

const INVERSA_PAUTA = [["1", "-1/2", "1"], ["5/2", "-3/2", "1/2"], ["-3/2", "1", "-1/2"]];
const INVERSA_A8 = [["1", "3/2", "1"], ["5/2", "-1/2", "1/2"], ["-3/2", "0", "-1/2"]];
const base = { apiKey: "clave", region: "us-east-2", model: "us.meta.llama4-maverick-17b-instruct-v1:0", system: "Eres corrector.", content: [{ text: "Corrige." }], maxTokens: 1000 };

describe("adaptador de Bedrock (API Converse)", () => {
    it("arma la solicitud con la clave, el modelo codificado en la URL y las herramientas", async () => {
        const { fetchImpl, requests } = fakeBedrock([{ body: { output: { message: { role: "assistant", content: [{ text: "listo" }] } }, stopReason: "end_turn", usage: { inputTokens: 12, outputTokens: 3 } } }]);
        const turn = await createBedrockToolSession({ ...base, tools: GRADING_TOOLS, temperature: 0, fetchImpl }).next(null);

        expect(turn).toEqual({ text: "listo", toolCalls: [], usage: { promptTokens: 12, completionTokens: 3 } });
        expect(requests[0].url).toBe("https://bedrock-runtime.us-east-2.amazonaws.com/model/us.meta.llama4-maverick-17b-instruct-v1%3A0/converse");
        expect(requests[0].headers.Authorization).toBe("Bearer clave");
        expect(requests[0].body.system).toEqual([{ text: "Eres corrector." }]);
        expect(requests[0].body.inferenceConfig).toEqual({ maxTokens: 1000, temperature: 0 });
        const tools = (requests[0].body.toolConfig as { tools: Array<{ toolSpec: { name: string; inputSchema: { json: unknown } } }> }).tools;
        expect(tools.map((t) => t.toolSpec.name)).toEqual(["comparar_matrices", "verificar_producto", "aplicar_operaciones_fila"]);
        expect(tools[0].toolSpec.inputSchema.json).toMatchObject({ type: "object", required: ["alumno", "pauta"] });
    });

    it("sin herramientas no envía toolConfig", async () => {
        const { fetchImpl, requests } = fakeBedrock([{ body: { output: { message: { role: "assistant", content: [{ text: "ok" }] } } } }]);
        await createBedrockToolSession({ ...base, tools: [], fetchImpl }).next(null);
        expect(requests[0].body).not.toHaveProperty("toolConfig");
        expect(requests[0].body.inferenceConfig).toEqual({ maxTokens: 1000 });
    });

    it("ciclo completo: el modelo pide una herramienta y recibe su resultado en el turno siguiente", async () => {
        const { fetchImpl, requests } = fakeBedrock([
            { body: { output: { message: { role: "assistant", content: [{ text: "Voy a comparar." }, { toolUse: { toolUseId: "t1", name: "comparar_matrices", input: { alumno: INVERSA_A8, pauta: INVERSA_PAUTA } } }] } }, stopReason: "tool_use", usage: { inputTokens: 900, outputTokens: 80 } } },
            { body: { output: { message: { role: "assistant", content: [{ text: '{"puntaje_total": 5}' }] } }, stopReason: "end_turn", usage: { inputTokens: 1100, outputTokens: 40 } } },
        ]);
        const out = await runToolLoop({ session: createBedrockToolSession({ ...base, tools: GRADING_TOOLS, fetchImpl }), runTool: runGradingTool });

        expect(out).toMatchObject({ text: '{"puntaje_total": 5}', turns: 2, toolCallCount: 1, stoppedBy: "respuesta", usage: { promptTokens: 2000, completionTokens: 120 } });
        // Segunda solicitud: historial = mensaje inicial, turno del modelo (con su toolUse) y el resultado.
        const messages = requests[1].body.messages as Array<{ role: string; content: Array<Record<string, unknown>> }>;
        expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
        expect(messages[1].content[1]).toHaveProperty("toolUse.toolUseId", "t1");
        const result = messages[2].content[0].toolResult as { toolUseId: string; status: string; content: Array<{ json: Record<string, unknown> }> };
        expect(result.toolUseId).toBe("t1");
        expect(result.status).toBe("success");
        expect(result.content[0].json).toMatchObject({ iguales: false, columnas_iguales: [1, 3] });
    });

    it("un error de la herramienta viaja con estado de error", async () => {
        const { fetchImpl, requests } = fakeBedrock([
            { body: { output: { message: { role: "assistant", content: [{ toolUse: { toolUseId: "t9", name: "comparar_matrices", input: { alumno: [["a-1"]], pauta: [["0"]] } } }] } } } },
            { body: { output: { message: { role: "assistant", content: [{ text: "sigo sin la herramienta" }] } } } },
        ]);
        await runToolLoop({ session: createBedrockToolSession({ ...base, tools: GRADING_TOOLS, fetchImpl }), runTool: runGradingTool });
        const messages = requests[1].body.messages as Array<{ content: Array<{ toolResult?: { status: string } }> }>;
        expect(messages[2].content[0].toolResult?.status).toBe("error");
    });

    it("un rechazo de Bedrock sube como error legible", async () => {
        const { fetchImpl } = fakeBedrock([{ status: 403, body: { Message: "Your account is currently being verified." } }]);
        await expect(createBedrockToolSession({ ...base, tools: [], fetchImpl }).next(null)).rejects.toThrow("Bedrock 403: Your account is currently being verified.");
    });
});

describe("Bedrock: llamada simple y adjuntos (06-nov-2026)", () => {
    const info = { modelId: "m", region: "us-east-2", supportsImages: true, documentMode: "texto" as const, supportsTools: false, maxOutputTokens: 4000 };

    it("traduce texto, imagen y PDF a bloques de Converse", () => {
        const blocks = toBedrockContent(
            [
                { type: "text", text: "hola" },
                { type: "image", source: { type: "base64", media_type: "image/png", data: "AAA" } },
                { type: "document", source: { type: "base64", media_type: "application/pdf", data: "BBB" } },
            ],
            info,
            "Nova",
        );
        expect(blocks).toEqual([
            { text: "hola" },
            { image: { format: "png", source: { bytes: "AAA" } } },
            { document: { format: "pdf", name: "adjunto-1", source: { bytes: "BBB" } } },
        ]);
    });

    it("avisa si el modelo no acepta imágenes o PDF", () => {
        const img = [{ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data: "A" } }];
        expect(() => toBedrockContent(img, { ...info, supportsImages: false }, "Nova")).toThrow(/no acepta imágenes/);
        const pdf = [{ type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: "A" } }];
        expect(() => toBedrockContent(pdf, { ...info, documentMode: "no" }, "Nova")).toThrow(/no acepta PDF/);
    });

    it("converse(): texto, razonamiento, tokens con caché y fin de respuesta", async () => {
        const { fetchImpl, requests } = fakeBedrock([{
            body: {
                output: { message: { role: "assistant", content: [{ reasoningContent: { reasoningText: { text: "pienso" } } }, { text: "OK" }] } },
                stopReason: "max_tokens",
                usage: { inputTokens: 10, outputTokens: 2, cacheReadInputTokens: 5 },
            },
        }]);
        const r = await converse({ ...base, temperature: 0.2, fetchImpl });
        expect(r).toEqual({ text: "OK", thinking: "pienso", finish: "truncado", stopReason: "max_tokens", usage: { promptTokens: 10, completionTokens: 2, cacheReadTokens: 5, cacheCreationTokens: 0 } });
        expect(requests[0].body).not.toHaveProperty("toolConfig");
        expect(requests[0].body.inferenceConfig).toEqual({ maxTokens: 1000, temperature: 0.2 });
    });

    it("converse(): el error de Bedrock sube con su mensaje", async () => {
        const { fetchImpl } = fakeBedrock([{ status: 403, body: { message: "You don't have access to the model" } }]);
        await expect(converse({ ...base, fetchImpl })).rejects.toThrow("Bedrock 403: You don't have access to the model");
    });

    it("bedrockFinish", () => {
        expect(bedrockFinish("end_turn")).toBe("ok");
        expect(bedrockFinish("guardrail_intervened")).toBe("rechazado");
        expect(bedrockFinish("content_filtered")).toBe("rechazado");
    });
});

describe("errores de Bedrock con pista en español", () => {
    it("explica la clave vencida, el perfil de inferencia y el acceso", () => {
        expect(bedrockErrorMessage(403, "Bearer Token has expired")).toMatch(/venció/);
        expect(bedrockErrorMessage(400, "Invocation of model ID amazon.nova-pro-v1:0 with on-demand throughput isn't supported.")).toMatch(/perfil de inferencia/);
        expect(bedrockErrorMessage(403, "You don't have access to the model with the specified model ID.")).toMatch(/Model access/);
        expect(bedrockErrorMessage(500, undefined)).toBe("Bedrock 500: error sin detalle.");
    });
});
