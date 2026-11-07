import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// El Agente de pauta se prueba sin llamar a ningún proveedor ni a la base:
// runLlm y markTraceFailed se reemplazan por dobles.
const runLlm = vi.fn();
const markTraceFailed = vi.fn();
vi.mock("@/lib/llmRun", () => ({
    runLlm: (...args: unknown[]) => runLlm(...args),
    markTraceFailed: (...args: unknown[]) => markTraceFailed(...args),
}));

import { describeProviderError, extractRubricStructureFromPauta, pautaModelChain } from "./pautaStructure";

const SUBJECTS = [{ subject: "algebra_lineal", label: "Álgebra Lineal" }, { subject: "general", label: "General" }];
const CONTEXT = { title: "Prueba 1", courseName: "Álgebra Lineal", description: null };
const PAUTA = { kind: "document" as const, data: "JVBERi0=" };
const ENV_KEYS = ["PAUTA_MODEL", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY"];

function answer(model: string, body: unknown) {
    return { text: typeof body === "string" ? body : JSON.stringify(body), traceId: `trace-${model}`, modelUsed: model };
}

const VALID = {
    asignatura: "algebra_lineal",
    justificacion_asignatura: "El curso es Álgebra Lineal.",
    criterios: [
        { nombre: "P1.a", descripcion: null, respuesta_referencia: "…", puntaje_maximo: 2 },
        { nombre: "P1.b", descripcion: null, respuesta_referencia: null, puntaje_maximo: 4 },
    ],
};

describe("Agente de pauta", () => {
    const saved: Record<string, string | undefined> = {};

    beforeEach(() => {
        for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
        process.env.ANTHROPIC_API_KEY = "x";
        process.env.GEMINI_API_KEY = "x";
        runLlm.mockReset();
        markTraceFailed.mockReset();
    });

    afterEach(() => {
        for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    });

    describe("pautaModelChain", () => {
        it("usa la lista por defecto: Gemini 3.6 Flash y de respaldo 3.8 Flash", () => {
            expect(pautaModelChain()).toEqual(["gemini-3.6-flash", "gemini-3.8-flash"]);
        });

        it("descarta los modelos de proveedores sin clave de API", () => {
            process.env.PAUTA_MODEL = "gemini-3.6-flash,claude-sonnet-4-6";
            delete process.env.GEMINI_API_KEY;
            expect(pautaModelChain()).toEqual(["claude-sonnet-4-6"]);
        });

        it("PAUTA_MODEL reemplaza la lista e ignora ids desconocidos y repetidos", () => {
            process.env.PAUTA_MODEL = "gemini-3.8-flash, no-existe ,claude-sonnet-5,gemini-3.8-flash";
            expect(pautaModelChain()).toEqual(["gemini-3.8-flash", "claude-sonnet-5"]);
        });
    });

    describe("describeProviderError", () => {
        it("reconoce la falta de saldo y la cuota", () => {
            expect(describeProviderError(new Error('400 {"error":{"message":"Your credit balance is too low"}}'))).toBe("la cuenta del proveedor no tiene saldo");
            expect(describeProviderError(new Error('{"error":{"code":429,"message":"You exceeded your current quota"}}'))).toBe("se alcanzó el límite de uso del proveedor");
            expect(describeProviderError(new Error("503 This model is currently experiencing high demand"))).toBe("el proveedor está saturado");
        });

        it("el 429 por minuto de Gemini no se confunde con falta de saldo", () => {
            const gemini429 = '{"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details.","status":"RESOURCE_EXHAUSTED"}}';
            expect(describeProviderError(new Error(gemini429))).toBe("se alcanzó el límite de uso del proveedor");
        });
    });

    describe("extractRubricStructureFromPauta", () => {
        it("con el primer modelo disponible no deja nota de respaldo", async () => {
            runLlm.mockResolvedValueOnce(answer("gemini-3.6-flash", VALID));
            const out = await extractRubricStructureFromPauta(PAUTA, "ev-1", SUBJECTS, CONTEXT);
            expect(runLlm).toHaveBeenCalledTimes(1);
            expect(out.criteria.map((c) => [c.name, c.maxScore])).toEqual([["P1.a", 2], ["P1.b", 4]]);
            expect(out.subject).toBe("algebra_lineal");
            expect(out.modelUsed).toBe("gemini-3.6-flash");
            expect(out.fallbackNote).toBeNull();
        });

        it("si el primer modelo falla, lee la pauta con el siguiente y lo dice", async () => {
            runLlm.mockRejectedValueOnce(new Error("503 This model is currently experiencing high demand"));
            runLlm.mockResolvedValueOnce(answer("gemini-3.8-flash", "```json\n" + JSON.stringify(VALID) + "\n```"));
            const out = await extractRubricStructureFromPauta(PAUTA, "ev-1", SUBJECTS, CONTEXT);
            expect(runLlm.mock.calls.map((c) => (c[0] as { model: string }).model)).toEqual(["gemini-3.6-flash", "gemini-3.8-flash"]);
            expect(out.modelUsed).toBe("gemini-3.8-flash");
            expect(out.criteria).toHaveLength(2);
            expect(out.fallbackNote).toContain("Gemini 3.8 Flash");
            expect(out.fallbackNote).toContain("saturado");
        });

        it("con PAUTA_MODEL, si Google falla entero, termina en Claude", async () => {
            process.env.PAUTA_MODEL = "gemini-3.6-flash,gemini-3.8-flash,claude-sonnet-4-6";
            runLlm.mockRejectedValueOnce(new Error("429 You exceeded your current quota"));
            runLlm.mockRejectedValueOnce(new Error("429 You exceeded your current quota"));
            runLlm.mockResolvedValueOnce(answer("claude-sonnet-4-6", VALID));
            const out = await extractRubricStructureFromPauta(PAUTA, "ev-1", SUBJECTS, CONTEXT);
            expect(out.modelUsed).toBe("claude-sonnet-4-6");
            expect(out.fallbackNote).toContain("Claude Sonnet 4.6");
        });

        it("si la respuesta no es JSON, prueba con el siguiente modelo", async () => {
            runLlm.mockResolvedValueOnce(answer("gemini-3.6-flash", "no pude leer el archivo"));
            runLlm.mockResolvedValueOnce(answer("gemini-3.8-flash", VALID));
            const out = await extractRubricStructureFromPauta(PAUTA, "ev-1", SUBJECTS, CONTEXT);
            expect(markTraceFailed).toHaveBeenCalledWith("trace-gemini-3.6-flash", "json_invalido", expect.any(String));
            expect(out.modelUsed).toBe("gemini-3.8-flash");
        });

        it("si ningún modelo responde, el error nombra el motivo de cada uno", async () => {
            runLlm.mockRejectedValue(new Error("429 You exceeded your current quota"));
            await expect(extractRubricStructureFromPauta(PAUTA, "ev-1", SUBJECTS, CONTEXT))
                .rejects.toThrow(/Ningún modelo pudo leer la pauta.*Gemini 3\.6 Flash.*Gemini 3\.8 Flash/);
            expect(runLlm).toHaveBeenCalledTimes(2);
        });

        it("una pauta sin preguntas falla sin gastar en otro modelo", async () => {
            runLlm.mockResolvedValueOnce(answer("gemini-3.6-flash", { asignatura: "general", criterios: [] }));
            await expect(extractRubricStructureFromPauta(PAUTA, "ev-1", SUBJECTS, CONTEXT)).rejects.toThrow("no encontró preguntas");
            expect(runLlm).toHaveBeenCalledTimes(1);
            expect(markTraceFailed).toHaveBeenCalledWith("trace-gemini-3.6-flash", "sin_resultado", expect.any(String));
        });

        it("sin ninguna clave de API avisa que no hay modelo disponible", async () => {
            delete process.env.ANTHROPIC_API_KEY;
            delete process.env.GEMINI_API_KEY;
            await expect(extractRubricStructureFromPauta(PAUTA, "ev-1", SUBJECTS, CONTEXT)).rejects.toThrow("No hay ningún modelo disponible");
            expect(runLlm).not.toHaveBeenCalled();
        });
    });
});
