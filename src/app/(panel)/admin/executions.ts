import type { Prisma } from "@prisma/client";
import { getModel, pricingAt } from "@/lib/models";

// 27-sep-2026: utilidades del registro de ejecuciones (EvaluationTrace) que
// comparten el panel de admin, la pestaña "Ejecuciones" y su exportación a CSV.

export const AGENT_LABELS: Record<string, string> = {
    Pauta: "Agente de pauta",
    Ingesta: "Agente de Ingesta",
    Laboratorio: "Laboratorio de transcripción",
    Router: "Router",
    Grader: "Grader",
};

export const STATUS_LABELS: Record<string, string> = {
    ok: "OK",
    error: "Error de la API",
    json_invalido: "JSON inválido",
    sin_resultado: "Sin resultado",
    truncado: "Respuesta cortada",
    rechazado: "Rechazada por el modelo",
};

export function agentLabel(role: string): string {
    return AGENT_LABELS[role] ?? role;
}

export function executionStatusLabel(status: string): string {
    return STATUS_LABELS[status] ?? status;
}

export function statusBadgeClass(status: string): string {
    if (status === "ok") return "bg-success-subtle text-success";
    if (status === "truncado") return "bg-warning-subtle text-warning";
    return "bg-danger-subtle text-danger";
}

export function formatCost(usd: number | null): string {
    if (usd == null) return "—";
    if (usd === 0) return "$0";
    if (usd < 0.001) return "< $0.001";
    return `$${usd.toFixed(4)}`;
}

export function formatTokens(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
}

export function formatDateTime(d: Date): string {
    return new Date(d).toLocaleString("es-CL", {
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    });
}

export interface CostBreakdown {
    input: number;
    cacheWrite: number;
    cacheRead: number;
    output: number;
    total: number;
}

/** Costo por componente (USD). null si el modelo no está en el catálogo. */
export function costBreakdown(
    modelId: string,
    t: { promptTokens: number; completionTokens: number; cacheCreationTokens: number; cacheReadTokens: number; createdAt?: Date | null },
): CostBreakdown | null {
    const model = getModel(modelId);
    if (!model) return null;
    // Precio vigente cuando ocurrió la llamada (cambios programados en models.ts).
    const p = pricingAt(model, t.createdAt ?? null);
    const input = (t.promptTokens * p.input) / 1_000_000;
    const cacheWrite = (t.cacheCreationTokens * p.cacheWrite) / 1_000_000;
    const cacheRead = (t.cacheReadTokens * p.cacheRead) / 1_000_000;
    const output = (t.completionTokens * p.output) / 1_000_000;
    return { input, cacheWrite, cacheRead, output, total: input + cacheWrite + cacheRead + output };
}

// ── Filtros (compartidos por la tabla y el CSV) ──────────────────────────────

export interface ExecutionFilters {
    agente?: string;
    estado?: string;
    modelo?: string;
    profesor?: string;
    desde?: string; // YYYY-MM-DD
    hasta?: string; // YYYY-MM-DD, inclusive
    evaluacion?: string; // id de la evaluación
}

type RawParams = Record<string, string | string[] | undefined>;

export function parseFilters(params: RawParams): ExecutionFilters {
    const get = (k: string) => {
        const v = params[k];
        const s = (Array.isArray(v) ? v[0] : v)?.trim();
        return s ? s : undefined;
    };
    const date = (k: string) => {
        const v = get(k);
        return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
    };
    return {
        agente: get("agente"),
        estado: get("estado"),
        modelo: get("modelo"),
        profesor: get("profesor"),
        desde: date("desde"),
        hasta: date("hasta"),
        evaluacion: get("evaluacion"),
    };
}

export function buildWhere(f: ExecutionFilters): Prisma.EvaluationTraceWhereInput {
    const where: Prisma.EvaluationTraceWhereInput = {};
    if (f.agente) where.agentRole = f.agente;
    if (f.estado) where.status = f.estado;
    if (f.modelo) where.modelUsed = f.modelo;
    if (f.profesor) where.professorId = f.profesor === "ninguno" ? null : f.profesor;
    if (f.evaluacion) where.assessmentId = f.evaluacion;
    if (f.desde || f.hasta) {
        where.createdAt = {
            ...(f.desde ? { gte: new Date(`${f.desde}T00:00:00`) } : {}),
            ...(f.hasta ? { lte: new Date(`${f.hasta}T23:59:59.999`) } : {}),
        };
    }
    return where;
}

/** Query string de los filtros (para paginar y exportar sin perderlos). */
export function filtersQuery(f: ExecutionFilters, extra: Record<string, string | number> = {}): string {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) params.set(k, v);
    for (const [k, v] of Object.entries(extra)) params.set(k, String(v));
    const s = params.toString();
    return s ? `?${s}` : "";
}
