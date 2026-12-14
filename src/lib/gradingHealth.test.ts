import { describe, expect, it } from "vitest";
import { MONITOR_DEFAULT_HOURS, RETRIED_TRACE_PREFIX, parseMonitorHours, summarizeGradingHealth } from "./gradingHealth";

const base = { hours: 3, traceFailures: [], failedItems: 0, stuckJobs: 0, resumedJobs: 0 };

describe("summarizeGradingHealth", () => {
    it("sin fallas está ok, aunque se haya reanudado un lote", () => {
        const h = summarizeGradingHealth({ ...base, resumedJobs: 1 });
        expect(h.ok).toBe(true);
        expect(h.problems).toEqual([]);
        expect(h.counts.resumedJobs).toBe(1);
    });

    it("una falla de la Ingesta solo se informa (se corrige en un paso)", () => {
        const h = summarizeGradingHealth({ ...base, traceFailures: [{ agentRole: "Ingesta", errorMessage: "503" }] });
        expect(h.ok).toBe(true);
        expect(h.counts.ingesta).toBe(1);
        expect(h.errors).toEqual([{ agent: "Ingesta", message: "503", count: 1 }]);
    });

    it("un intento del Grader que se reintentó solo se informa", () => {
        const h = summarizeGradingHealth({
            ...base,
            traceFailures: [{ agentRole: "Grader", errorMessage: `${RETRIED_TRACE_PREFIX}La IA respondió sin el puntaje de cada pregunta` }],
        });
        expect(h.ok).toBe(true);
        expect(h.counts.grader).toBe(0);
        expect(h.counts.graderRetried).toBe(1);
        expect(h.errors).toHaveLength(1);
    });

    it("si el reintento también falla, cuenta como falla", () => {
        const h = summarizeGradingHealth({
            ...base,
            traceFailures: [
                { agentRole: "Grader", errorMessage: `${RETRIED_TRACE_PREFIX}La IA respondió sin el puntaje de cada pregunta` },
                { agentRole: "Grader", errorMessage: "La IA respondió sin el puntaje de cada pregunta" },
            ],
        });
        expect(h.ok).toBe(false);
        expect(h.counts.grader).toBe(1);
        expect(h.counts.graderRetried).toBe(1);
    });

    it("fallas del Grader, la pauta, entregas en error o lotes trabados no están ok", () => {
        const h = summarizeGradingHealth({
            ...base,
            traceFailures: [
                { agentRole: "Grader", errorMessage: "Gemini 429: cuota diaria" },
                { agentRole: "Grader", errorMessage: "Gemini 429:   cuota diaria" },
                { agentRole: "Pauta", errorMessage: null },
            ],
            failedItems: 2,
            stuckJobs: 1,
        });
        expect(h.ok).toBe(false);
        expect(h.problems).toEqual([
            "2 llamadas fallidas del Grader",
            "1 llamada fallida del Agente de pauta",
            "2 entregas de un lote en error",
            "1 lote trabado (más de 30 min sin avanzar)",
        ]);
        expect(h.errors[0]).toEqual({ agent: "Grader", message: "Gemini 429: cuota diaria", count: 2 });
        expect(h.errors[1]).toEqual({ agent: "Pauta", message: "sin mensaje", count: 1 });
    });

    it("recorta los mensajes largos", () => {
        const h = summarizeGradingHealth({ ...base, traceFailures: [{ agentRole: "Grader", errorMessage: "x".repeat(500) }] });
        expect(h.errors[0].message).toHaveLength(120);
    });
});

describe("parseMonitorHours", () => {
    it("valor por defecto y límites", () => {
        expect(parseMonitorHours(null)).toBe(MONITOR_DEFAULT_HOURS);
        expect(parseMonitorHours("abc")).toBe(MONITOR_DEFAULT_HOURS);
        expect(parseMonitorHours("0")).toBe(1);
        expect(parseMonitorHours("6")).toBe(6);
        expect(parseMonitorHours("100000")).toBe(168);
    });
});
