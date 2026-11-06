import { describe, expect, it } from "vitest";
import { parsePolicyInput, subjectKeyFromLabel } from "./routingPolicyEdit";

const base = { label: "Física I", model: "gemini-3.6-flash", guidance: "Guía", temperature: "0.1" };

describe("parsePolicyInput", () => {
    it("arma la clave desde el nombre y normaliza los campos", () => {
        const r = parsePolicyInput({ ...base, twoStep: true, tools: true, notes: "  " });
        expect("data" in r && r.data).toMatchObject({ subject: "fisica_i", label: "Física I", temperature: 0.1, thinking: "off", effort: null, notes: null, twoStep: true, tools: true });
        // Gemini 3.6 Flash no acepta temperatura (models.ts): se avisa.
        expect("warnings" in r && r.warnings).toEqual(["Gemini 3.6 Flash no acepta temperatura: se omite al llamarlo."]);
        const sinTemp = parsePolicyInput({ ...base, temperature: null, twoStep: true, tools: true });
        expect("warnings" in sinTemp && sinTemp.warnings).toEqual([]);
    });

    it("rechaza modelo, clave, temperatura, esfuerzo y guía inválidos", () => {
        expect(parsePolicyInput({ ...base, model: "no-existe" })).toEqual({ error: "Modelo desconocido." });
        expect("error" in parsePolicyInput({ ...base, subject: "Con Espacios" })).toBe(true);
        expect("error" in parsePolicyInput({ ...base, temperature: 3 })).toBe(true);
        expect("error" in parsePolicyInput({ ...base, effort: "turbo" })).toBe(true);
        expect("error" in parsePolicyInput({ ...base, guidance: "  " })).toBe(true);
        expect("error" in parsePolicyInput({ ...base, label: "" })).toBe(true);
    });

    it("avisa sin bloquear las combinaciones que no tienen efecto", () => {
        const r = parsePolicyInput({ ...base, model: "claude-sonnet-5", tools: true });
        expect("warnings" in r && r.warnings.length).toBe(3);
    });

    it("vacío = temperatura del modelo", () => {
        const r = parsePolicyInput({ ...base, temperature: "" });
        expect("data" in r && r.data.temperature).toBeNull();
    });
});

describe("subjectKeyFromLabel", () => {
    it("quita tildes y signos", () => {
        expect(subjectKeyFromLabel("  Ecuaciones Diferenciales (EDO) ")).toBe("ecuaciones_diferenciales_edo");
    });
});
