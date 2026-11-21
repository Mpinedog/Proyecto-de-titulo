import { describe, expect, it } from "vitest";
import { escapeControlCharsInStrings, escapeStrayQuotes, extractJsonText, findJsonObject, parseLlmJson, repairInvalidEscapes } from "./llmJson";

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

    it("extrae el JSON cuando viene rodeado de otro texto", () => {
        // Amazon Nova: razonamiento antes del JSON.
        const nova = '<thinking>La herramienta indica {diferencias} en la columna 2.</thinking>\n{"puntaje_total": 5.5, "c": "usa {llaves} y \\"comillas\\""}';
        expect(parseLlmJson<{ puntaje_total: number; c: string }>(nova)).toEqual({ puntaje_total: 5.5, c: 'usa {llaves} y "comillas"' });
        // Llama 4 Maverick: el JSON asignado a una variable, como código.
        const llama = 'import json\n# Definir la respuesta\nrespuesta = {"puntaje_total": 6.6, "detalle": {"P1": 2}}\nprint(json.dumps(respuesta))';
        expect(parseLlmJson<{ puntaje_total: number }>(llama).puntaje_total).toBe(6.6);
        expect(findJsonObject("sin objeto")).toBeNull();
        expect(findJsonObject('{"a": 1} y después {"b": 2}')).toBe('{"a": 1}');
    });

    it("acepta saltos de línea sin escapar dentro de un texto y no toma un objeto interno", () => {
        // Caso real (Gemini 3.6 Flash, 09-nov-2026, Antropología en dos pasos): el
        // razonamiento en varios párrafos con saltos de línea reales. Antes, el objeto
        // completo no se leía y findJsonObject devolvía el puntaje de una sola pregunta.
        const raw = '```json\n{\n  "puntaje_total": 35.0,\n  "razonamiento": "Pregunta 1.a: obtiene 4.0.\n\nPregunta 1.b:\tbien.",\n  "puntajes_por_pregunta": [\n    { "nombre": "Pregunta 1.a", "puntaje": 4.0, "comentario": "Bien." }\n  ]\n}\n```';
        expect(() => JSON.parse(extractJsonText(raw))).toThrow();
        const parsed = parseLlmJson<{ puntaje_total: number; razonamiento: string; puntajes_por_pregunta: unknown[] }>(raw);
        expect(parsed.puntaje_total).toBe(35);
        expect(parsed.razonamiento).toBe("Pregunta 1.a: obtiene 4.0.\n\nPregunta 1.b:\tbien.");
        expect(parsed.puntajes_por_pregunta).toHaveLength(1);
    });

    it("escapa caracteres de control solo dentro de los textos", () => {
        expect(escapeControlCharsInStrings('{\n "a": "x\ny",\n "b": "\\"q\\"\t"\n}')).toBe('{\n "a": "x\\ny",\n "b": "\\"q\\"\\t"\n}');
        // Junto con LaTeX de una sola barra.
        expect(parseLlmJson<{ c: string }>('{"c": "usa $\\vec{v}$\ny sigue"}').c).toBe("usa $\\vec{v}$\ny sigue");
    });

    it("acepta comillas dobles sin escapar dentro de un texto", () => {
        // Caso real (Gemini 3.6 Flash, 09-nov-2026): «la "corporeidad"» dentro del razonamiento.
        const raw = '```json\n{\n  "puntaje_total": 41.5,\n  "razonamiento": "Menciona la interioridad y la "corporeidad" del cuerpo.",\n  "puntajes_por_pregunta": [{ "nombre": "P1", "puntaje": 4, "comentario": "Usa "máquina" bien." }]\n}\n```';
        expect(() => JSON.parse(extractJsonText(raw))).toThrow();
        const parsed = parseLlmJson<{ razonamiento: string; puntajes_por_pregunta: Array<{ comentario: string }> }>(raw);
        expect(parsed.razonamiento).toBe('Menciona la interioridad y la "corporeidad" del cuerpo.');
        expect(parsed.puntajes_por_pregunta[0].comentario).toBe('Usa "máquina" bien.');
        // No cambia un JSON que ya es válido.
        const ok = '{"a": "x \\"y\\"", "b": ["c", "d"], "e": {"f": "g"}}';
        expect(escapeStrayQuotes(ok)).toBe(ok);
    });

    it("agrega la coma que falta entre dos campos en líneas distintas", () => {
        // Caso real (Gemini 3.6 Flash, 09-nov-2026), junto con comillas internas y saltos de línea.
        const raw = '{\n "razonamiento": "Usa la "unidad" de Spaemann.\n\nBien."\n "retroalimentacion_general": "Excelente.",\n "puntajes_por_pregunta": []\n}';
        const parsed = parseLlmJson<{ razonamiento: string; retroalimentacion_general: string }>(raw);
        expect(parsed.razonamiento).toBe('Usa la "unidad" de Spaemann.\n\nBien.');
        expect(parsed.retroalimentacion_general).toBe("Excelente.");
        // Una comilla interna seguida de coma y de texto («"acto impropio", pero…»).
        const raw2 = '{"r": "habla de \\"torpeza\\" o \\"acto impropio", pero entiende lo íntimo.", "n": 1}';
        expect(parseLlmJson<{ r: string; n: number }>(raw2)).toEqual({ r: 'habla de "torpeza" o "acto impropio", pero entiende lo íntimo.', n: 1 });
    });

    it("sigue fallando si el texto no es JSON", () => {
        expect(() => parseLlmJson("no pude leer el archivo")).toThrow(SyntaxError);
        expect(() => parseLlmJson('{"a": 1')).toThrow(SyntaxError);
    });
});
