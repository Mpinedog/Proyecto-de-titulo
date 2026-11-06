import { describe, expect, it } from "vitest";
import { applyQuickOverrides, maxTotal, parseCriteria } from "./quickGrading";
import type { RoutingDecision } from "./router";

const decision: RoutingDecision = {
    subject: "algebra_lineal",
    subjectLabel: "Álgebra Lineal",
    policyId: "p1",
    policySource: "default",
    model: "gemini-3.6-flash",
    thinking: "off",
    effort: null,
    temperature: 0,
    guidance: "",
    twoStep: false,
    tools: false,
    reasoning: "Ruta.",
};

describe("parseCriteria", () => {
    it("descarta las sin nombre y repara ids, nombres repetidos y puntajes", () => {
        const c = parseCriteria([
            { id: "a", name: " P1 ", maxScore: "2.5" },
            { id: "a", name: "P1", maxScore: -3 },
            { name: "" },
            { name: "P3", maxScore: "x" },
            "basura",
        ]);
        expect(c.map((x) => [x.id, x.name, x.maxScore])).toEqual([
            ["a", "P1", 2.5],
            ["q2", "P1 (2)", 0],
            ["q3", "P3", 0],
        ]);
        expect(maxTotal(c)).toBe(2.5);
        expect(parseCriteria(null)).toEqual([]);
    });
});

describe("applyQuickOverrides", () => {
    it("sin ajustes deja la ruta igual", () => {
        expect(applyQuickOverrides(decision, false, { twoStep: null, tools: null }, true)).toEqual(decision);
    });

    it("fuerza dos pasos y prende las herramientas de la política con Gemini", () => {
        const d = applyQuickOverrides(decision, true, { twoStep: true, tools: null }, true);
        expect(d.twoStep).toBe(true);
        expect(d.tools).toBe(true);
        expect(d.reasoning).toContain("dos pasos");
    });

    it("las herramientas piden dos pasos y Gemini", () => {
        expect(applyQuickOverrides(decision, false, { twoStep: false, tools: true }, true).tools).toBe(false);
        expect(applyQuickOverrides(decision, false, { twoStep: true, tools: true }, false).tools).toBe(false);
    });
});
