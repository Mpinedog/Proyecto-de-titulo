import { afterEach, describe, expect, it } from "vitest";
import { redactPersonalData, transcribeModel } from "./transcriber";

describe("redactPersonalData (Agente de Ingesta)", () => {
    it("borra el RUT con y sin puntos", () => {
        expect(redactPersonalData("alumno 12.345.678-9 hoja 1")).toBe("alumno [RUT omitido] hoja 1");
        expect(redactPersonalData("RUN 9876543-K")).toBe("RUN [RUT omitido]");
        expect(redactPersonalData("rut 20123456 - k")).toBe("rut [RUT omitido]");
    });

    it("borra lo que sigue a las etiquetas Nombre y RUT al comienzo de una línea", () => {
        const text = "=== Página 1 ===\nNombre: Juan Pérez Soto\nRUT: 12.345.678-9\nP1 a) i)";
        expect(redactPersonalData(text)).toBe("=== Página 1 ===\nNombre: [omitido]\nRUT: [omitido]\nP1 a) i)");
    });

    it("no toca los números ni las operaciones de las respuestas", () => {
        const text = "[ 1 -1/2 3 | 12345678 ]\nF2 = F2 - 2F1\n123456 - 7 = 123449\nRESULTADO FINAL: x = 3/2";
        expect(redactPersonalData(text)).toBe(text);
    });
});

describe("transcribeModel", () => {
    const saved = { TRANSCRIBE_MODEL: process.env.TRANSCRIBE_MODEL, GEMINI_API_KEY: process.env.GEMINI_API_KEY };
    afterEach(() => {
        for (const [k, v] of Object.entries(saved)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    });

    it("usa Gemini 3.5 Flash si hay clave de Google", () => {
        delete process.env.TRANSCRIBE_MODEL;
        process.env.GEMINI_API_KEY = "x";
        expect(transcribeModel()).toBe("gemini-3.6-flash");
    });

    it("sin clave del proveedor o con un id fuera del catálogo no hay transcriptor", () => {
        delete process.env.TRANSCRIBE_MODEL;
        delete process.env.GEMINI_API_KEY;
        expect(transcribeModel()).toBeNull();
        process.env.GEMINI_API_KEY = "x";
        process.env.TRANSCRIBE_MODEL = "modelo-inexistente";
        expect(transcribeModel()).toBeNull();
    });
});
