import { describe, expect, it } from "vitest";
import { classifyProviderError, retryDelay, retryNote, withRetry, DEFAULT_RETRY, type RetryDeps } from "./llmRetry";

// Errores con la forma en que llegan de cada proveedor (mensaje y status del SDK).
function apiError(status: number, message: string): Error {
    return Object.assign(new Error(message), { status });
}

const GEMINI_503 = apiError(503, '{"error":{"code":503,"message":"This model is currently experiencing high demand. Please try again later.","status":"UNAVAILABLE"}}');
const GEMINI_504 = apiError(504, '{"error":{"code":504,"message":"Deadline expired before operation could complete.","status":"DEADLINE_EXCEEDED"}}');
const GEMINI_429_MIN = apiError(429, '{"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details.","status":"RESOURCE_EXHAUSTED","details":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel"},{"retryDelay":"12s"}]}}');
const GEMINI_429_DIA = apiError(429, '{"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details.","status":"RESOURCE_EXHAUSTED","details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"},{"retryDelay":"40s"}]}}');
const ANTHROPIC_SALDO = apiError(400, '400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}');
const GEMINI_TOPE = apiError(403, '{"error":{"code":403,"message":"Spend cap breached for project: projects/123 for service: generativelanguage.googleapis.com.","status":"PERMISSION_DENIED"}}');
const ANTHROPIC_529 = apiError(529, '529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}');

describe("classifyProviderError", () => {
    it("reintenta saturación, plazo vencido, red y límite por minuto", () => {
        expect(classifyProviderError(GEMINI_503)).toMatchObject({ kind: "saturado", retryable: true });
        expect(classifyProviderError(ANTHROPIC_529)).toMatchObject({ kind: "saturado", retryable: true });
        expect(classifyProviderError(GEMINI_504)).toMatchObject({ kind: "plazo", retryable: true });
        expect(classifyProviderError(new Error("fetch failed"))).toMatchObject({ kind: "red", retryable: true });
        expect(classifyProviderError(GEMINI_429_MIN)).toEqual({ kind: "limite", retryable: true, retryAfterMs: 12000 });
    });

    it("no reintenta la cuota diaria, la falta de saldo ni una solicitud inválida", () => {
        expect(classifyProviderError(GEMINI_429_DIA)).toMatchObject({ kind: "cuota_diaria", retryable: false });
        expect(classifyProviderError(ANTHROPIC_SALDO)).toMatchObject({ kind: "saldo", retryable: false });
        expect(classifyProviderError(GEMINI_TOPE)).toMatchObject({ kind: "tope_gasto", retryable: false });
        expect(classifyProviderError(apiError(400, "400 Invalid argument: temperature"))).toMatchObject({ kind: "otro", retryable: false });
        expect(classifyProviderError(apiError(401, "401 invalid x-api-key"))).toMatchObject({ kind: "clave", retryable: false });
    });

    it("lee el código del mensaje cuando el error no trae status", () => {
        expect(classifyProviderError(new Error("503 Service Unavailable"))).toMatchObject({ kind: "saturado" });
        expect(classifyProviderError(new Error('{"error":{"code":429,"message":"Too many requests"}}'))).toMatchObject({ kind: "limite" });
    });

    it("toma la espera de la cabecera retry-after", () => {
        const e = Object.assign(new Error("429 rate_limit_error"), { status: 429, headers: new Headers({ "retry-after": "7" }) });
        expect(classifyProviderError(e).retryAfterMs).toBe(7000);
    });
});

describe("retryDelay", () => {
    it("crece de forma exponencial y respeta la espera del proveedor", () => {
        const info = { kind: "saturado" as const, retryable: true, retryAfterMs: null };
        expect(retryDelay(1, info, DEFAULT_RETRY, 1)).toBe(2000);
        expect(retryDelay(2, info, DEFAULT_RETRY, 1)).toBe(4000);
        expect(retryDelay(1, info, DEFAULT_RETRY, 0)).toBe(1000);
        expect(retryDelay(1, { ...info, retryAfterMs: 12000 }, DEFAULT_RETRY, 1)).toBe(12000);
        // Si pide esperar más que el máximo, no se reintenta.
        expect(retryDelay(1, { ...info, retryAfterMs: 90000 }, DEFAULT_RETRY, 1)).toBeNull();
    });
});

function fakeDeps(): RetryDeps & { waits: number[] } {
    let t = 0;
    const waits: number[] = [];
    return {
        waits,
        now: () => t,
        random: () => 1,
        sleep: async (ms) => { waits.push(ms); t += ms; },
    };
}

describe("withRetry", () => {
    it("si el segundo intento responde, devuelve el resultado y anota el reintento", async () => {
        const deps = fakeDeps();
        let calls = 0;
        const out = await withRetry(async () => { calls++; if (calls === 1) throw GEMINI_503; return "ok"; }, {}, {}, deps);
        expect(out.value).toBe("ok");
        expect(calls).toBe(2);
        expect(deps.waits).toEqual([2000]);
        expect(out.retries).toHaveLength(1);
        expect(retryNote(out.retries, true)).toBe("1 reintento (el proveedor está saturado; 2 s de espera).");
    });

    it("no reintenta la cuota diaria", async () => {
        const deps = fakeDeps();
        let calls = 0;
        await expect(withRetry(async () => { calls++; throw GEMINI_429_DIA; }, {}, {}, deps)).rejects.toBe(GEMINI_429_DIA);
        expect(calls).toBe(1);
        expect(deps.waits).toEqual([]);
    });

    it("se rinde al tercer intento y entrega la lista al registro", async () => {
        const deps = fakeDeps();
        let calls = 0;
        let given: unknown[] = [];
        await expect(
            withRetry(async () => { calls++; throw GEMINI_504; }, {}, { onGiveUp: (log) => { given = log; } }, deps),
        ).rejects.toBe(GEMINI_504);
        expect(calls).toBe(3);
        expect(deps.waits).toEqual([2000, 4000]);
        expect(given).toHaveLength(3);
        expect(retryNote(given as never, false)).toBe("2 reintentos (el proveedor no respondió a tiempo; 6 s de espera), sin éxito: el intento 3 también falló.");
    });

    it("no empieza otro intento si se pasaría del presupuesto de tiempo", async () => {
        const deps = fakeDeps();
        let calls = 0;
        // Cada intento "tarda" 70 s: 70 + 2 de espera cabe en 120 s; 142 + 4 ya no.
        const slow = async () => { calls++; await deps.sleep(70000); throw GEMINI_503; };
        await expect(withRetry(slow, {}, {}, deps)).rejects.toBe(GEMINI_503);
        expect(calls).toBe(2);
    });
});
