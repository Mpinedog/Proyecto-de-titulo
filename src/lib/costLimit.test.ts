import { describe, expect, it } from "vitest";
import { DEFAULT_PROFESSOR_COST_LIMIT_USD, evaluateLimits, formatUsd, usageCostUsd } from "./costLimit";
import { DEFAULT_MODEL, estimateCostUsd } from "./models";

describe("costLimit", () => {
    it("parte con US$ 1 por profesor", () => {
        expect(DEFAULT_PROFESSOR_COST_LIMIT_USD).toBe(1);
    });

    it("suma el costo por modelo y cuenta 0 un modelo fuera del catálogo", () => {
        const usage = { promptTokens: 100_000, completionTokens: 20_000, cacheReadTokens: 50_000 };
        const one = estimateCostUsd(DEFAULT_MODEL, usage)!;
        expect(one).toBeGreaterThan(0);
        const total = usageCostUsd([
            { modelUsed: DEFAULT_MODEL, ...usage },
            { modelUsed: DEFAULT_MODEL, ...usage },
            { modelUsed: "modelo-que-no-existe", promptTokens: 1_000_000, completionTokens: 1_000_000 },
        ]);
        expect(total).toBeCloseTo(2 * one, 10);
    });

    it("deja seguir bajo el tope y corta al llegar", () => {
        const base = { correctionsUsed: 3, correctionLimit: null, costLimitUsd: 1 };
        expect(evaluateLimits({ ...base, costUsedUsd: 0.99 }).allowed).toBe(true);
        const stop = evaluateLimits({ ...base, costUsedUsd: 1 });
        expect(stop).toMatchObject({ allowed: false, reason: "cost" });
        expect(stop.message).toContain("US$ 1,00 de US$ 1,00");
    });

    it("sin tope ni límite no corta, y el límite de correcciones va primero", () => {
        expect(evaluateLimits({ correctionsUsed: 999, correctionLimit: null, costUsedUsd: 50, costLimitUsd: null }).allowed).toBe(true);
        const both = evaluateLimits({ correctionsUsed: 50, correctionLimit: 50, costUsedUsd: 2, costLimitUsd: 1 });
        expect(both.reason).toBe("corrections");
        expect(both.message).toContain("(50/50)");
    });

    it("formatea dólares con coma decimal", () => {
        expect(formatUsd(0.4)).toBe("US$ 0,40");
        expect(formatUsd(12.345)).toBe("US$ 12,35");
    });
});
