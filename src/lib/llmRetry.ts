// 07-nov-2026: reintento ante fallas pasajeras del proveedor de IA.
//
// En la demo del 4-nov, Gemini respondió 503 ("high demand") al leer la pauta y
// "Deadline expired" al corregir, y la corrección falló sin reintentar: el SDK
// de Google no reintenta si no se le pide, y si se le pide reintenta cualquier
// 429, incluida la cuota diaria (reintentarla solo gasta peticiones).
//
// Por eso el reintento vive acá, igual para todos los proveedores (runLlm en
// llmRun.ts lo usa; a los SDK de Anthropic y OpenAI se les apagan sus propios
// reintentos para no multiplicarlos):
// - se reintenta: saturación (500, 502, 503, 529), plazo vencido (504,
//   DEADLINE_EXCEEDED), errores de red y el límite por minuto (429);
// - no se reintenta: falta de saldo, tope de gasto, cuota diaria, clave rechazada ni errores
//   de la solicitud (400): volver a pedir no cambia el resultado.
// Espera exponencial con variación aleatoria (2 s, 4 s...) y un presupuesto de
// tiempo total, para no pasarse del tope de la función en Vercel (300 s).

export type ProviderErrorKind =
    | "saldo"
    | "tope_gasto"
    | "cuota_diaria"
    | "limite"
    | "clave"
    | "saturado"
    | "plazo"
    | "red"
    | "otro";

export interface ProviderErrorInfo {
    kind: ProviderErrorKind;
    retryable: boolean;
    // Espera que sugiere el proveedor (Gemini: "retryDelay": "33s"; cabecera retry-after).
    retryAfterMs: number | null;
}

const RETRYABLE: Record<ProviderErrorKind, boolean> = {
    saldo: false,
    tope_gasto: false,
    cuota_diaria: false,
    limite: true,
    clave: false,
    saturado: true,
    plazo: true,
    red: true,
    otro: false,
};

function errorMessage(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

// Código HTTP: el que trae el error de los SDK (status) o el que aparece al
// inicio del mensaje / en el JSON del cuerpo ("code": 503).
function errorStatus(e: unknown, message: string): number | null {
    const status = (e as { status?: unknown } | null)?.status;
    if (typeof status === "number") return status;
    const lead = /^\s*(\d{3})\b/.exec(message);
    if (lead) return Number(lead[1]);
    const code = /"code"\s*:\s*(\d{3})\b/.exec(message);
    return code ? Number(code[1]) : null;
}

function parseRetryAfter(e: unknown, message: string): number | null {
    const headers = (e as { headers?: unknown } | null)?.headers;
    let header: string | null = null;
    if (headers && typeof (headers as Headers).get === "function") header = (headers as Headers).get("retry-after");
    else if (headers && typeof headers === "object") {
        const value = (headers as Record<string, unknown>)["retry-after"];
        if (typeof value === "string") header = value;
    }
    if (header && /^\d+(\.\d+)?$/.test(header.trim())) return Math.round(Number(header) * 1000);
    const delay = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(message) ?? /retry in (\d+(?:\.\d+)?)\s*s/i.exec(message);
    return delay ? Math.round(Number(delay[1]) * 1000) : null;
}

/** Clasifica el error de un proveedor de IA y dice si vale la pena reintentar. */
export function classifyProviderError(e: unknown): ProviderErrorInfo {
    const message = errorMessage(e);
    const status = errorStatus(e, message);
    const info = (kind: ProviderErrorKind): ProviderErrorInfo => ({
        kind,
        retryable: RETRYABLE[kind],
        retryAfterMs: RETRYABLE[kind] ? parseRetryAfter(e, message) : null,
    });

    // Sin saldo. No se usa "billing" a secas: el 429 por minuto de Gemini
    // también dice "check your plan and billing details".
    if (/credit balance|no credits|insufficient_quota/i.test(message)) return info("saldo");
    // Tope de gasto del proyecto de Google (403 PERMISSION_DENIED "Spend cap
    // breached"): sin esto se confundía con una clave rechazada (08-nov-2026).
    if (/spend(ing)? cap/i.test(message)) return info("tope_gasto");
    if (status === 429 || /RESOURCE_EXHAUSTED|rate.?limit|quota/i.test(message)) {
        // La cuota diaria se recupera recién al día siguiente.
        if (/per.?day|PerDay|daily/i.test(message)) return info("cuota_diaria");
        return info("limite");
    }
    if (status === 401 || status === 403 || /api key|authentication|permission denied/i.test(message)) return info("clave");
    if (status === 504 || /DEADLINE_EXCEEDED|deadline expired|timed? ?out|ETIMEDOUT/i.test(message)) return info("plazo");
    if ((status !== null && [500, 502, 503, 529].includes(status)) || /overloaded|UNAVAILABLE|high demand|INTERNAL/.test(message)) {
        return info("saturado");
    }
    if (/ECONNRESET|ECONNREFUSED|EAI_AGAIN|socket hang up|fetch failed|connection error|network/i.test(message)) return info("red");
    return info("otro");
}

/** El mismo error en una frase para el profesor. */
export function describeProviderErrorKind(kind: ProviderErrorKind): string | null {
    switch (kind) {
        case "saldo": return "la cuenta del proveedor no tiene saldo";
        case "tope_gasto": return "la cuenta del proveedor llegó a su tope de gasto";
        case "cuota_diaria": return "se alcanzó la cuota diaria del proveedor";
        case "limite": return "se alcanzó el límite de uso del proveedor";
        case "clave": return "la clave de API fue rechazada";
        case "saturado": return "el proveedor está saturado";
        case "plazo": return "el proveedor no respondió a tiempo";
        case "red": return "no hubo respuesta del proveedor";
        default: return null;
    }
}

export interface RetryOptions {
    // Intentos en total, incluido el primero.
    maxAttempts: number;
    baseDelayMs: number;
    maxDelayMs: number;
    // No se empieza un intento nuevo si, con la espera, el total pasaría de esto.
    budgetMs: number;
}

// Con la corrección en dos pasos son dos llamadas (Ingesta y Grader) dentro de
// los 300 s de la función: 120 s de presupuesto por llamada deja margen. El
// máximo de espera es 60 s porque el 429 por minuto de Gemini suele pedir ~30 s.
export const DEFAULT_RETRY: RetryOptions = { maxAttempts: 3, baseDelayMs: 2000, maxDelayMs: 60000, budgetMs: 120000 };

export interface RetryLog {
    // Intento que falló (1 = el primero).
    attempt: number;
    kind: ProviderErrorKind;
    waitMs: number;
    message: string;
}

export interface RetryDeps {
    sleep: (ms: number) => Promise<void>;
    now: () => number;
    random: () => number;
}

const realDeps: RetryDeps = {
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    random: () => Math.random(),
};

/** Espera antes del intento siguiente; null si no conviene reintentar. */
export function retryDelay(attempt: number, info: ProviderErrorInfo, options: RetryOptions, random: number): number | null {
    // Exponencial (2 s, 4 s, 8 s...) con variación entre 50 % y 100 % para que
    // varias correcciones en paralelo no reintenten todas a la vez.
    const backoff = Math.min(options.maxDelayMs, options.baseDelayMs * 2 ** (attempt - 1)) * (0.5 + random / 2);
    if (info.retryAfterMs === null) return Math.round(backoff);
    // Si el proveedor pide esperar más que el máximo, no se reintenta.
    if (info.retryAfterMs > options.maxDelayMs) return null;
    return Math.round(Math.max(backoff, info.retryAfterMs));
}

/**
 * Ejecuta fn y la reintenta ante fallas pasajeras. Devuelve el resultado y la
 * lista de intentos fallidos; si se agotan los intentos, lanza el último error
 * (con la lista en onGiveUp, para dejarla en el registro).
 */
export async function withRetry<T>(
    fn: (attempt: number) => Promise<T>,
    options: Partial<RetryOptions> = {},
    hooks: { onGiveUp?: (log: RetryLog[]) => void } = {},
    deps: RetryDeps = realDeps,
): Promise<{ value: T; retries: RetryLog[] }> {
    const opts = { ...DEFAULT_RETRY, ...options };
    const start = deps.now();
    const log: RetryLog[] = [];
    for (let attempt = 1; ; attempt++) {
        try {
            return { value: await fn(attempt), retries: log };
        } catch (e) {
            const info = classifyProviderError(e);
            const wait = info.retryable && attempt < opts.maxAttempts ? retryDelay(attempt, info, opts, deps.random()) : null;
            const message = errorMessage(e).replace(/\s+/g, " ").slice(0, 200);
            if (wait === null || deps.now() - start + wait > opts.budgetMs) {
                if (log.length > 0) hooks.onGiveUp?.([...log, { attempt, kind: info.kind, waitMs: 0, message }]);
                throw e;
            }
            log.push({ attempt, kind: info.kind, waitMs: wait, message });
            await deps.sleep(wait);
        }
    }
}

/** Nota para el registro de ejecuciones: cuántos reintentos y por qué. */
export function retryNote(log: RetryLog[], succeeded: boolean): string | null {
    const retried = succeeded ? log : log.slice(0, -1);
    if (retried.length === 0) return null;
    const reasons = [...new Set(retried.map((r) => describeProviderErrorKind(r.kind) ?? r.kind))].join("; ");
    const waited = Math.round(retried.reduce((s, r) => s + r.waitMs, 0) / 100) / 10;
    const plural = retried.length === 1 ? "reintento" : "reintentos";
    return `${retried.length} ${plural} (${reasons}; ${waited} s de espera)${succeeded ? "" : `, sin éxito: el intento ${log.length} también falló`}.`;
}
