import type { RoutingPolicy } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { routeAssessment, type RoutingInput } from "./router";

function policy(subject: string, overrides: Partial<RoutingPolicy> = {}): RoutingPolicy {
    return {
        id: `pol-${subject}`,
        subject,
        label: subject === "general" ? "General" : subject,
        model: "claude-sonnet-4-6",
        thinking: "off",
        effort: null,
        temperature: 0,
        guidance: `guía de ${subject}`,
        twoStep: false,
        tools: false,
        source: "default",
        notes: null,
        updatedAt: new Date(0),
        ...overrides,
    };
}

const POLICIES = [
    policy("general"),
    policy("algebra_lineal", { label: "Álgebra Lineal", model: "claude-opus-5", thinking: "adaptive", effort: "high" }),
];

function input(overrides: Partial<RoutingInput> = {}): RoutingInput {
    return { subjectCategory: null, subjectCategorySource: null, modelOverride: null, temperatureOverride: null, ...overrides };
}

describe("routeAssessment (Agente Router)", () => {
    it("usa la política de la asignatura asignada", () => {
        const d = routeAssessment(input({ subjectCategory: "algebra_lineal", subjectCategorySource: "ia" }), POLICIES);
        expect(d.subject).toBe("algebra_lineal");
        expect(d.model).toBe("claude-opus-5");
        expect(d.thinking).toBe("adaptive");
        expect(d.effort).toBe("high");
        expect(d.guidance).toBe("guía de algebra_lineal");
        expect(d.reasoning).toContain("detectada por el Agente de pauta");
    });

    it("la corrección en dos pasos sale de la política (apagada por defecto)", () => {
        const oneStep = routeAssessment(input({ subjectCategory: "algebra_lineal" }), POLICIES);
        expect(oneStep.twoStep).toBe(false);
        expect(oneStep.reasoning).toContain("un paso");
        const twoStep = routeAssessment(
            input({ subjectCategory: "algebra_lineal" }),
            [policy("general"), policy("algebra_lineal", { twoStep: true })],
        );
        expect(twoStep.twoStep).toBe(true);
        expect(twoStep.reasoning).toContain("Agente de Ingesta");
    });

    it("las herramientas solo se activan en dos pasos y con Gemini", () => {
        const route = (overrides: Partial<RoutingPolicy>, modelOverride: string | null = null) =>
            routeAssessment(input({ subjectCategory: "algebra_lineal", modelOverride }), [policy("general"), policy("algebra_lineal", overrides)]);
        expect(route({ tools: true, twoStep: true, model: "gemini-3.5-flash" }).tools).toBe(true);
        const oneStep = route({ tools: true, twoStep: false, model: "gemini-3.5-flash" });
        expect(oneStep.tools).toBe(false);
        expect(oneStep.reasoning).toContain("solo se usan en dos pasos");
        const claude = route({ tools: true, twoStep: true, model: "gemini-3.5-flash" }, "claude-sonnet-4-6");
        expect(claude.tools).toBe(false);
        expect(claude.reasoning).toContain("solo funcionan con modelos de Gemini");
        expect(route({ tools: false, twoStep: true }).tools).toBe(false);
    });

    it("indica cuando la asignatura la fijó el profesor", () => {
        const d = routeAssessment(input({ subjectCategory: "algebra_lineal", subjectCategorySource: "profesor" }), POLICIES);
        expect(d.reasoning).toContain("fijada por el profesor");
    });

    it("cae en General si no hay asignatura o no está en la tabla", () => {
        expect(routeAssessment(input(), POLICIES).subject).toBe("general");
        const d = routeAssessment(input({ subjectCategory: "quimica" }), POLICIES);
        expect(d.subject).toBe("general");
        expect(d.reasoning).toContain("no está en la tabla de ruteo");
    });

    it("el modelo y la temperatura fijados en la evaluación ganan sobre la tabla", () => {
        const d = routeAssessment(
            input({ subjectCategory: "algebra_lineal", modelOverride: "claude-haiku-4-5", temperatureOverride: 0.7 }),
            POLICIES,
        );
        expect(d.model).toBe("claude-haiku-4-5");
        expect(d.temperature).toBe(0.7);
    });

    it("ignora un esfuerzo desconocido y un razonamiento distinto de adaptive", () => {
        const d = routeAssessment(input(), [policy("general", { thinking: "raro", effort: "turbo" })]);
        expect(d.thinking).toBe("off");
        expect(d.effort).toBeNull();
    });

    it("falla si la tabla de ruteo está vacía", () => {
        expect(() => routeAssessment(input(), [])).toThrow("La tabla de ruteo está vacía.");
    });
});
