// 28-nov-2026: chequeo periódico de la corrección (GET /api/health/grading).
// Lo llama un workflow de GitHub Actions cada 3 horas (.github/workflows/monitor.yml);
// si hay fallas responde 503, el workflow falla y GitHub avisa por correo.
//
// Cuenta, en las últimas `hours` horas y solo en evaluaciones reales (no el
// laboratorio ni la corrección rápida del ADMIN):
// - llamadas fallidas del Grader y del Agente de pauta (una evaluación sin
//   preguntas no se puede corregir);
// - entregas de un lote que terminaron en error;
// - lotes que siguen «corriendo» sin avanzar.
// Las fallas de la Ingesta (transcripción) solo se informan: la corrección
// sigue en un paso.
// Guarda conteos y el texto del error del proveedor, nunca nombres de alumnos.

export const MONITOR_DEFAULT_HOURS = 3;
export const MONITOR_MAX_HOURS = 24 * 7;
/** Un lote «corriendo» sin cambios por más de esto se considera trabado. */
export const STUCK_JOB_MS = 30 * 60_000;

/**
 * 04-dic-2026: prefijo del mensaje de un intento del Grader que no sirvió y se
 * reintentó (grader.ts). Si el reintento también falla, esa segunda fila va sin
 * prefijo y es la que cuenta como falla; las reintentadas solo se informan.
 */
export const RETRIED_TRACE_PREFIX = "Reintentada: ";

export function isRetriedFailure(t: TraceFailure): boolean {
    return (t.errorMessage ?? "").startsWith(RETRIED_TRACE_PREFIX);
}

export type TraceFailure = { agentRole: string; errorMessage: string | null };

export type GradingHealthInput = {
    hours: number;
    traceFailures: TraceFailure[];
    failedItems: number;
    stuckJobs: number;
    resumedJobs: number;
};

export type GradingHealth = {
    ok: boolean;
    hours: number;
    counts: { grader: number; graderRetried: number; pauta: number; ingesta: number; failedItems: number; stuckJobs: number; resumedJobs: number };
    problems: string[];
    errors: Array<{ agent: string; message: string; count: number }>;
};

/** Horas a revisar a partir del query string: entero entre 1 y una semana. */
export function parseMonitorHours(raw: string | null): number {
    const n = Number(raw);
    if (!raw || !Number.isFinite(n)) return MONITOR_DEFAULT_HOURS;
    return Math.min(MONITOR_MAX_HOURS, Math.max(1, Math.round(n)));
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function summarizeGradingHealth(input: GradingHealthInput): GradingHealth {
    const byRole = (role: string) => input.traceFailures.filter((t) => t.agentRole === role && !isRetriedFailure(t)).length;
    const counts = {
        grader: byRole("Grader"),
        graderRetried: input.traceFailures.filter((t) => t.agentRole === "Grader" && isRetriedFailure(t)).length,
        pauta: byRole("Pauta"),
        ingesta: byRole("Ingesta"),
        failedItems: input.failedItems,
        stuckJobs: input.stuckJobs,
        resumedJobs: input.resumedJobs,
    };

    const problems: string[] = [];
    if (counts.grader > 0) problems.push(`${plural(counts.grader, "llamada fallida", "llamadas fallidas")} del Grader`);
    if (counts.pauta > 0) problems.push(`${plural(counts.pauta, "llamada fallida", "llamadas fallidas")} del Agente de pauta`);
    if (counts.failedItems > 0) problems.push(`${plural(counts.failedItems, "entrega", "entregas")} de un lote en error`);
    if (counts.stuckJobs > 0) problems.push(`${plural(counts.stuckJobs, "lote trabado", "lotes trabados")} (más de 30 min sin avanzar)`);

    // Mensajes de error agrupados (los primeros 120 caracteres), más frecuentes primero.
    const grouped = new Map<string, { agent: string; message: string; count: number }>();
    for (const t of input.traceFailures) {
        const message = (t.errorMessage ?? "sin mensaje").replace(/\s+/g, " ").trim().slice(0, 120);
        const key = `${t.agentRole}|${message}`;
        const g = grouped.get(key) ?? { agent: t.agentRole, message, count: 0 };
        g.count += 1;
        grouped.set(key, g);
    }
    const errors = [...grouped.values()].sort((a, b) => b.count - a.count).slice(0, 5);

    return { ok: problems.length === 0, hours: input.hours, counts, problems, errors };
}
