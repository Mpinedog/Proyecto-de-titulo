import { describe, expect, it } from "vitest";
import { RETRIED_TRACE_PREFIX } from "./gradingHealth";
import { buildSessions, sessionSignals, summarizeBudget, traceCostUsd, usageByAgent, usageByAssessment, type UsageEvent, type UsageTrace } from "./professorUsage";

const at = (hhmm: string) => new Date(`2026-12-04T${hhmm}:00Z`);

function trace(p: Partial<UsageTrace> & { createdAt: Date }): UsageTrace {
    return {
        agentRole: "Grader",
        status: "ok",
        errorMessage: null,
        // Gemini 3.6 Flash: US$ 0,75 entrada y 3,75 salida por millón.
        modelUsed: "gemini-3.6-flash",
        promptTokens: 1_000_000,
        completionTokens: 0,
        cacheCreationTokens: 0,
        cacheReadTokens: 0,
        assessmentId: "A",
        ...p,
    };
}

const event = (hhmm: string, action: string, details: unknown = null, assessmentId: string | null = "A"): UsageEvent => ({
    createdAt: at(hhmm), action, details, assessmentId,
});

describe("summarizeBudget", () => {
    it("calcula lo que queda y cuántos exámenes alcanzan (caso Organización Industrial)", () => {
        const b = summarizeBudget({ costUsedUsd: 0.52, costLimitUsd: 1, correctionsUsed: 20, correctionLimit: 50 });
        expect(b.costRemainingUsd).toBeCloseTo(0.48);
        expect(b.costUsedPct).toBeCloseTo(52);
        expect(b.correctionsRemaining).toBe(30);
        expect(b.avgCostPerCorrectionUsd).toBeCloseTo(0.026);
        expect(b.examsLeftByCost).toBe(18);
        expect(b.examsLeft).toBe(18);
        expect(b.blockedBy).toBeNull();
    });

    it("si el límite de correcciones es menor, manda ese", () => {
        const b = summarizeBudget({ costUsedUsd: 0.1, costLimitUsd: 10, correctionsUsed: 10, correctionLimit: 12 });
        expect(b.examsLeft).toBe(2);
    });

    it("con el tope alcanzado queda bloqueado y sin exámenes", () => {
        const b = summarizeBudget({ costUsedUsd: 1.02, costLimitUsd: 1, correctionsUsed: 40, correctionLimit: null });
        expect(b.costRemainingUsd).toBe(0);
        expect(b.examsLeft).toBe(0);
        expect(b.blockedBy).toBe("cost");
    });

    it("sin topes ni correcciones no inventa estimaciones", () => {
        const b = summarizeBudget({ costUsedUsd: 0, costLimitUsd: null, correctionsUsed: 0, correctionLimit: null });
        expect(b.costRemainingUsd).toBeNull();
        expect(b.avgCostPerCorrectionUsd).toBeNull();
        expect(b.examsLeft).toBeNull();
    });
});

describe("usageByAgent", () => {
    it("separa el gasto por agente, con lo que se pagó en llamadas que no sirvieron", () => {
        const rows = usageByAgent([
            trace({ createdAt: at("02:00") }),
            trace({ createdAt: at("02:01"), status: "sin_resultado", errorMessage: `${RETRIED_TRACE_PREFIX}faltó` }),
            trace({ createdAt: at("02:02"), agentRole: "Pauta", promptTokens: 2_000_000 }),
            trace({ createdAt: at("02:03"), agentRole: "Router", promptTokens: 0 }),
        ]);
        expect(rows.map((r) => r.agentRole)).toEqual(["Grader", "Pauta"]);
        expect(rows[0]).toMatchObject({ calls: 2, failedCalls: 1, retriedCalls: 1 });
        expect(rows[0].costUsd).toBeCloseTo(1.5);
        expect(rows[0].failedCostUsd).toBeCloseTo(0.75);
        expect(rows[0].share).toBeCloseTo(0.5);
        expect(rows[1].costUsd).toBeCloseTo(1.5);
    });
});

describe("usageByAssessment", () => {
    it("agrupa por evaluación, la más reciente primero", () => {
        const rows = usageByAssessment([
            trace({ createdAt: at("01:00"), assessmentId: "B" }),
            trace({ createdAt: at("02:00") }),
            trace({ createdAt: at("02:05"), status: "error" }),
            trace({ createdAt: at("02:06"), agentRole: "Pauta" }),
        ]);
        expect(rows.map((r) => r.assessmentId)).toEqual(["A", "B"]);
        expect(rows[0]).toMatchObject({ calls: 3, corrections: 1, failedCalls: 1 });
        expect(rows[0].firstAt).toEqual(at("02:00"));
        expect(rows[0].lastAt).toEqual(at("02:06"));
    });
});

describe("buildSessions", () => {
    it("arma la sesión del 03-dic: pasos juntados, notas y costo de la IA", () => {
        const sessions = buildSessions(
            [
                event("02:23", "auth.login", null, null),
                event("02:24", "course.created", null, null),
                event("02:26", "assessment.pauta_read"),
                event("02:26", "assessment.pauta_read"),
                event("02:31", "submissions.uploaded"),
                event("02:32", "submissions.uploaded"),
                event("02:33", "grading.ai", { grade: 5.3 }),
                event("02:34", "grading.ai", { grade: 3 }),
                event("02:42", "grading.ai_failed"),
                event("02:45", "export.excel", { rows: 21 }),
            ],
            [
                trace({ createdAt: at("02:26"), agentRole: "Pauta" }),
                trace({ createdAt: at("02:33") }),
                trace({ createdAt: at("02:34") }),
                trace({ createdAt: at("02:42"), status: "sin_resultado" }),
            ],
        );
        expect(sessions).toHaveLength(1);
        const s = sessions[0];
        expect(s.start).toEqual(at("02:23"));
        expect(s.end).toEqual(at("02:45"));
        expect(s.steps.map((x) => [x.action, x.count])).toEqual([
            ["auth.login", 1],
            ["course.created", 1],
            ["assessment.pauta_read", 2],
            ["submissions.uploaded", 2],
            ["grading.ai", 2],
            ["grading.ai_failed", 1],
            ["export.excel", 1],
        ]);
        expect(s.steps[4].grades).toEqual([5.3, 3]);
        expect(s).toMatchObject({ llmCalls: 4, failedCalls: 1, corrections: 2, assessmentIds: ["A"] });
        expect(s.costUsd).toBeCloseTo(3);
    });

    it("corta la sesión tras 30 minutos sin nada y deja la más reciente primero", () => {
        const sessions = buildSessions(
            [event("01:00", "auth.login", null, null), event("01:20", "export.excel"), event("02:00", "auth.login", null, null)],
            [],
        );
        expect(sessions.map((s) => s.start)).toEqual([at("02:00"), at("01:00")]);
        expect(sessions[1].end).toEqual(at("01:20"));
    });

    it("las llamadas de un lote alargan la sesión aunque no haya acciones", () => {
        const sessions = buildSessions([event("01:00", "grading.batch_started")], [trace({ createdAt: at("01:25") }), trace({ createdAt: at("01:50") })]);
        expect(sessions).toHaveLength(1);
        expect(sessions[0].end).toEqual(at("01:50"));
    });
});

describe("traceCostUsd", () => {
    it("un modelo fuera del catálogo cuenta 0", () => {
        expect(traceCostUsd(trace({ createdAt: at("01:00"), modelUsed: "no-existe" }))).toBe(0);
    });
});

describe("sessionSignals", () => {
    it("marca la pauta leída dos veces, la falla y el Excel sin revisar (03-dic)", () => {
        const [s] = buildSessions(
            [
                event("02:26", "assessment.pauta_read"),
                event("02:26", "assessment.pauta_read"),
                event("02:33", "grading.ai", { grade: 4 }),
                event("02:42", "grading.ai_failed"),
                event("02:45", "export.excel"),
            ],
            [],
        );
        expect(sessionSignals(s).map((x) => x.text)).toEqual([
            "Leyó la pauta 2 veces seguidas",
            "1 corrección falló",
            "Exportó las notas sin revisar ninguna",
        ]);
    });

    it("si revisó antes de exportar no lo marca y lo cuenta", () => {
        const [s] = buildSessions(
            [event("01:00", "grading.ai"), event("01:05", "grading.reviewed"), event("01:06", "grading.reviewed"), event("01:10", "export.excel")],
            [],
        );
        expect(sessionSignals(s)).toEqual([{ kind: "info", text: "Revisó o editó 2 correcciones" }]);
    });

    it("exportar sin haber corregido en la sesión no es una señal", () => {
        const [s] = buildSessions([event("01:00", "export.excel")], []);
        expect(sessionSignals(s)).toEqual([]);
    });
});
