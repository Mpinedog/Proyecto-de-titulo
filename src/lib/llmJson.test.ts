import { describe, expect, it } from "vitest";
import { extractJsonText, parseLlmJson, repairInvalidEscapes } from "./llmJson";

describe("parseLlmJson", () => {
    it("lee JSON plano y JSON dentro de un bloque de código", () => {
        expect(parseLlmJson<{ a: number }>('{"a": 1}')).toEqual({ a: 1 });
        expect(parseLlmJson<{ a: number }>('Aquí va:\n```json\n{"a": 2}\n```\nListo.')).toEqual({ a: 2 });
        expect(parseLlmJson<{ a: number }>('```\n{"a": 3}\n```')).toEqual({ a: 3 });
    });

    it("acepta LaTeX con una sola barra invertida en los comentarios", () => {
        // Caso real (Gemini 3.5 Flash, 11-oct-2026): "\vec" y "\hat" no son escapes de JSON.
        const raw = '```json\n{"puntaje_total": 7.1, "comentario": "No usa $L\\vec{z}=\\hat{e}_2$ ni $(A^2 - B^2)^t$"}\n```';
        expect(() => JSON.parse(extractJsonText(raw))).toThrow();
        const parsed = parseLlmJson<{ puntaje_total: number; comentario: string }>(raw);
        expect(parsed.puntaje_total).toBe(7.1);
        expect(parsed.comentario).toBe("No usa $L\\vec{z}=\\hat{e}_2$ ni $(A^2 - B^2)^t$");
    });

    it("no toca los escapes válidos ni las barras ya duplicadas", () => {
        const text = '{"a": "línea 1\\nlínea 2 \\"cita\\" \\\\vec \\u00e9"}';
        expect(repairInvalidEscapes(text)).toBe(text);
        expect(parseLlmJson<{ a: string }>(text).a).toBe('línea 1\nlínea 2 "cita" \\vec é');
    });

    it("repara un \\u que no es un código Unicode", () => {
        expect(parseLlmJson<{ a: string }>('{"a": "\\underline{x}"}').a).toBe("\\underline{x}");
    });

    it("sigue fallando si el texto no es JSON", () => {
        expect(() => parseLlmJson("no pude leer el archivo")).toThrow(SyntaxError);
        expect(() => parseLlmJson('{"a": 1')).toThrow(SyntaxError);
    });
});
