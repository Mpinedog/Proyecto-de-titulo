import type { Prisma } from "@prisma/client";
import { ACTIVITY_ACTIONS, type ActivityGroup } from "@/lib/activity";
import { modelLabel } from "@/lib/models";

// 27-nov-2026: filtros y textos de Administración → Actividad.

export type ActivityFilters = {
    usuario?: string;
    tipo?: ActivityGroup;
    desde?: string; // YYYY-MM-DD (hora de Chile)
    hasta?: string;
};

const GROUPS = new Set<string>(Object.values(ACTIVITY_ACTIONS).map((a) => a.group));

function first(v: string | string[] | undefined): string | undefined {
    const s = Array.isArray(v) ? v[0] : v;
    return s?.trim() || undefined;
}

function isDay(v: string | undefined): v is string {
    return !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

export function parseActivityFilters(params: Record<string, string | string[] | undefined>): ActivityFilters {
    const tipo = first(params.tipo);
    const desde = first(params.desde);
    const hasta = first(params.hasta);
    return {
        usuario: first(params.usuario),
        tipo: tipo && GROUPS.has(tipo) ? (tipo as ActivityGroup) : undefined,
        desde: isDay(desde) ? desde : undefined,
        hasta: isDay(hasta) ? hasta : undefined,
    };
}

/** Inicio del día en Chile (America/Santiago) como instante UTC. */
export function chileDayStart(day: string): Date {
    // Chile está en UTC-3 (verano) o UTC-4 (invierno): se prueba el desfase
    // que da la medianoche local de ese día.
    for (const offset of [3, 4]) {
        const candidate = new Date(`${day}T${String(offset).padStart(2, "0")}:00:00Z`);
        const local = candidate.toLocaleString("en-CA", { timeZone: "America/Santiago", hour12: false });
        if (local.startsWith(`${day}, 00:00`) || local.startsWith(`${day}, 24:00`)) return candidate;
    }
    return new Date(`${day}T03:00:00Z`);
}

export function actionsOfGroup(group: ActivityGroup): string[] {
    return Object.entries(ACTIVITY_ACTIONS).filter(([, v]) => v.group === group).map(([k]) => k);
}

export function buildActivityWhere(f: ActivityFilters): Prisma.ActivityEventWhereInput {
    const where: Prisma.ActivityEventWhereInput = {};
    if (f.usuario) where.userId = f.usuario;
    if (f.tipo) where.action = { in: actionsOfGroup(f.tipo) };
    if (f.desde || f.hasta) {
        where.createdAt = {
            ...(f.desde ? { gte: chileDayStart(f.desde) } : {}),
            ...(f.hasta ? { lt: new Date(chileDayStart(f.hasta).getTime() + 24 * 3600_000) } : {}),
        };
    }
    return where;
}

export function activityQuery(f: ActivityFilters & { pagina?: number }): string {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== "") q.set(k, String(v));
    const s = q.toString();
    return s ? `?${s}` : "";
}

export function formatChile(d: Date): string {
    return new Date(d).toLocaleString("es-CL", {
        timeZone: "America/Santiago",
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    });
}

/** "hace 5 min", "hace 3 h", "hace 2 días" o la fecha. */
export function timeAgo(d: Date | null, now: Date = new Date()): string {
    if (!d) return "Nunca";
    const min = Math.floor((now.getTime() - new Date(d).getTime()) / 60_000);
    if (min < 1) return "Recién";
    if (min < 60) return `Hace ${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `Hace ${h} h`;
    const days = Math.floor(h / 24);
    if (days < 30) return `Hace ${days} ${days === 1 ? "día" : "días"}`;
    return formatChile(d);
}

const VIA_LABELS: Record<string, string> = { lote: "en lote", individual: "una por una" };

/** Resumen corto del detalle guardado con la acción. */
export function describeDetails(action: string, raw: Prisma.JsonValue | null): string {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "";
    const d = raw as Record<string, unknown>;
    const parts: string[] = [];
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    const str = (v: unknown) => (typeof v === "string" && v ? v : null);

    if (num(d.grade) !== null) parts.push(`nota ${num(d.grade)!.toFixed(1)}`);
    if (num(d.score) !== null && num(d.grade) === null) parts.push(`${num(d.score)} pts`);
    if (str(d.model)) parts.push(modelLabel(str(d.model)!));
    if (d.twoStep === true) parts.push("dos pasos");
    if (str(d.via)) parts.push(VIA_LABELS[str(d.via)!] ?? str(d.via)!);
    if (num(d.ms) !== null) parts.push(`${Math.round(num(d.ms)! / 1000)} s`);
    if (num(d.count) !== null) {
        const n = num(d.count)!;
        const noun = action.startsWith("course.student") ? (n === 1 ? "alumno" : "alumnos") : n === 1 ? "examen" : "exámenes";
        parts.push(`${n} ${noun}${d.all === true ? " (lista completa)" : ""}${d.viaImport === true ? " desde planilla" : ""}`);
    }
    if (num(d.questions) !== null) parts.push(`${num(d.questions)} preguntas`);
    if (num(d.rows) !== null) parts.push(`${num(d.rows)} filas`);
    if (num(d.chars) !== null) parts.push(`${num(d.chars)} caracteres`);
    if (num(d.errors)) parts.push(`${num(d.errors)} con error`);
    if (str(d.subject)) parts.push(`ruta «${str(d.subject)}» ${str(d.change) ?? ""}`.trim());
    if (str(d.targetName)) parts.push(str(d.targetName)!);
    if (str(d.email)) parts.push(str(d.email)!);
    if (str(d.role)) parts.push(str(d.role) === "ADMIN" ? "administrador" : "profesor");
    if (d.pendingInvitation === true) parts.push("invitación pendiente");
    if (d.renewed === true) parts.push("link renovado");
    if (str(d.reason)) parts.push(str(d.reason)!);
    if (str(d.error)) parts.push(str(d.error)!);
    if (Array.isArray(d.fields) && d.fields.length > 0) parts.push(`cambió: ${d.fields.join(", ")}`);
    if (num(d.correctionLimit) !== null || d.correctionLimit === null && "correctionLimit" in d) {
        parts.push(`límite ${num(d.correctionLimit) ?? "sin límite"}`);
    }
    if (num(d.costLimitUsd) !== null || d.costLimitUsd === null && "costLimitUsd" in d) {
        const v = num(d.costLimitUsd);
        parts.push(`tope ${v === null ? "sin tope" : `US$ ${v.toFixed(2).replace(".", ",")}`}`);
    }
    return parts.join(" · ");
}

/** Período del resumen por persona: el del filtro de fechas o los últimos `days` días. */
export function summaryRange(f: ActivityFilters, days: number, now: Date = new Date()): { from: Date; to: Date } {
    return {
        from: f.desde ? chileDayStart(f.desde) : new Date(now.getTime() - days * 24 * 3600_000),
        to: f.hasta ? new Date(chileDayStart(f.hasta).getTime() + 24 * 3600_000) : now,
    };
}
