// 04-dic-2026: ficha de uso de un profesor (Administración → Profesores → ficha).
//
// Junta los dos registros que ya existían para responder tres preguntas:
// - ¿Cuánto le queda? Gasto y correcciones contra sus topes, y cuántos exámenes
//   más le alcanzan al costo promedio que ha tenido (todo incluido: pauta,
//   Ingesta, fallas y reintentos).
// - ¿En qué lo gastó? Por agente y por evaluación (EvaluationTrace).
// - ¿Qué hizo y cuándo? Sus sesiones de trabajo (ActivityEvent), cada una con
//   el costo de las llamadas a la IA que ocurrieron mientras tanto, para ver
//   dónde se traba la experiencia (pauta leída dos veces, fallas, exportar sin
//   revisar...).
//
// Funciones puras (sin base): la página hace las consultas. El gasto es el de
// los cursos a cargo del profesor (EvaluationTrace.professorId, igual que el
// tope en correctionLimit.ts); la actividad es la de su cuenta
// (ActivityEvent.userId).

import { evaluateLimits } from "./costLimit";
import { RETRIED_TRACE_PREFIX } from "./gradingHealth";
import { estimateCostUsd } from "./models";

export type UsageTrace = {
    createdAt: Date;
    agentRole: string;
    status: string;
    errorMessage: string | null;
    modelUsed: string;
    promptTokens: number;
    completionTokens: number;
    cacheCreationTokens: number;
    cacheReadTokens: number;
    assessmentId: string | null;
};

export type UsageEvent = {
    createdAt: Date;
    action: string;
    assessmentId: string | null;
    details: unknown;
};

/** Costo estimado de una llamada; un modelo fuera del catálogo cuenta 0. */
export function traceCostUsd(t: UsageTrace): number {
    return estimateCostUsd(t.modelUsed, t) ?? 0;
}

const isCorrection = (t: UsageTrace) => t.agentRole === "Grader" && t.status === "ok";
const isRetried = (t: UsageTrace) => (t.errorMessage ?? "").startsWith(RETRIED_TRACE_PREFIX);

// ─── Cuánto le queda ──────────────────────────────────────────────────────────

export type BudgetInput = {
    costUsedUsd: number;
    costLimitUsd: number | null;
    correctionsUsed: number;
    correctionLimit: number | null;
};

export type Budget = BudgetInput & {
    costRemainingUsd: number | null;
    /** 0–100 (o más, si se pasó); null sin tope. */
    costUsedPct: number | null;
    correctionsRemaining: number | null;
    /** Gasto total / correcciones: lo que le cuesta en promedio cada examen, todo incluido. */
    avgCostPerCorrectionUsd: number | null;
    /** Exámenes que le alcanzan con lo que queda del tope, al costo promedio. */
    examsLeftByCost: number | null;
    /** El menor entre lo que permite el tope de gasto y el de correcciones. */
    examsLeft: number | null;
    blockedBy: "cost" | "corrections" | null;
};

export function summarizeBudget(i: BudgetInput): Budget {
    const costRemainingUsd = i.costLimitUsd === null ? null : Math.max(0, i.costLimitUsd - i.costUsedUsd);
    const costUsedPct = i.costLimitUsd === null ? null : i.costLimitUsd > 0 ? (i.costUsedUsd / i.costLimitUsd) * 100 : 100;
    const correctionsRemaining = i.correctionLimit === null ? null : Math.max(0, i.correctionLimit - i.correctionsUsed);
    const avgCostPerCorrectionUsd = i.correctionsUsed > 0 ? i.costUsedUsd / i.correctionsUsed : null;
    const examsLeftByCost =
        costRemainingUsd === null || avgCostPerCorrectionUsd === null || avgCostPerCorrectionUsd <= 0
            ? null
            : Math.floor(costRemainingUsd / avgCostPerCorrectionUsd);
    const limits = [examsLeftByCost, correctionsRemaining].filter((n): n is number => n !== null);
    const decision = evaluateLimits(i);
    return {
        ...i,
        costRemainingUsd,
        costUsedPct,
        correctionsRemaining,
        avgCostPerCorrectionUsd,
        examsLeftByCost,
        examsLeft: decision.allowed ? (limits.length > 0 ? Math.min(...limits) : null) : 0,
        blockedBy: decision.reason,
    };
}

// ─── En qué lo gastó ──────────────────────────────────────────────────────────

export type AgentUsage = {
    agentRole: string;
    calls: number;
    /** Llamadas que no sirvieron (fallaron o se reintentaron): se pagan igual. */
    failedCalls: number;
    retriedCalls: number;
    costUsd: number;
    failedCostUsd: number;
    /** Parte del gasto total (0–1). */
    share: number;
};

export function usageByAgent(traces: UsageTrace[]): AgentUsage[] {
    const total = traces.reduce((s, t) => s + traceCostUsd(t), 0);
    const map = new Map<string, AgentUsage>();
    for (const t of traces) {
        if (t.agentRole === "Router") continue; // decide sin llamar a un LLM
        const row = map.get(t.agentRole) ?? { agentRole: t.agentRole, calls: 0, failedCalls: 0, retriedCalls: 0, costUsd: 0, failedCostUsd: 0, share: 0 };
        const cost = traceCostUsd(t);
        row.calls += 1;
        row.costUsd += cost;
        if (t.status !== "ok") {
            row.failedCalls += 1;
            row.failedCostUsd += cost;
            if (isRetried(t)) row.retriedCalls += 1;
        }
        map.set(t.agentRole, row);
    }
    return [...map.values()]
        .map((r) => ({ ...r, share: total > 0 ? r.costUsd / total : 0 }))
        .sort((a, b) => b.costUsd - a.costUsd);
}

export type AssessmentUsage = {
    /** null: llamadas sin evaluación (o de una evaluación borrada sin id). */
    assessmentId: string | null;
    calls: number;
    corrections: number;
    failedCalls: number;
    costUsd: number;
    firstAt: Date;
    lastAt: Date;
};

export function usageByAssessment(traces: UsageTrace[]): AssessmentUsage[] {
    const map = new Map<string | null, AssessmentUsage>();
    for (const t of traces) {
        if (t.agentRole === "Router") continue;
        const row = map.get(t.assessmentId) ?? {
            assessmentId: t.assessmentId, calls: 0, corrections: 0, failedCalls: 0, costUsd: 0, firstAt: t.createdAt, lastAt: t.createdAt,
        };
        row.calls += 1;
        if (isCorrection(t)) row.corrections += 1;
        if (t.status !== "ok") row.failedCalls += 1;
        row.costUsd += traceCostUsd(t);
        if (t.createdAt < row.firstAt) row.firstAt = t.createdAt;
        if (t.createdAt > row.lastAt) row.lastAt = t.createdAt;
        map.set(t.assessmentId, row);
    }
    return [...map.values()].sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
}

// ─── Qué hizo y cuándo ────────────────────────────────────────────────────────

/** Sin actividad por más de esto, empieza otra sesión (igual que activity.ts). */
export const SESSION_GAP_MS = 30 * 60_000;

/** Acciones seguidas iguales (misma acción y evaluación) se juntan en un paso. */
export type SessionStep = {
    action: string;
    assessmentId: string | null;
    count: number;
    first: Date;
    last: Date;
    /** Detalle de la primera acción del paso. */
    details: unknown;
    /** Notas de las correcciones con IA del paso (grading.ai). */
    grades: number[];
};

export type UsageSession = {
    start: Date;
    end: Date;
    steps: SessionStep[];
    /** Llamadas a la IA dentro de la sesión (las del lote siguen aunque cierre la página). */
    llmCalls: number;
    failedCalls: number;
    corrections: number;
    costUsd: number;
    assessmentIds: string[];
};

function gradeOf(details: unknown): number | null {
    if (!details || typeof details !== "object" || Array.isArray(details)) return null;
    const g = (details as Record<string, unknown>).grade;
    return typeof g === "number" && Number.isFinite(g) ? g : null;
}

/**
 * Agrupa la actividad y las llamadas a la IA en sesiones de trabajo, de la más
 * reciente a la más antigua. Una sesión termina tras SESSION_GAP_MS sin nada.
 */
export function buildSessions(events: UsageEvent[], traces: UsageTrace[], gapMs: number = SESSION_GAP_MS): UsageSession[] {
    type Item = { at: Date; event?: UsageEvent; trace?: UsageTrace };
    const items: Item[] = [
        ...events.map((e) => ({ at: e.createdAt, event: e })),
        ...traces.filter((t) => t.agentRole !== "Router").map((t) => ({ at: t.createdAt, trace: t })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());

    const sessions: UsageSession[] = [];
    let current: UsageSession | null = null;
    for (const item of items) {
        if (!current || item.at.getTime() - current.end.getTime() > gapMs) {
            current = { start: item.at, end: item.at, steps: [], llmCalls: 0, failedCalls: 0, corrections: 0, costUsd: 0, assessmentIds: [] };
            sessions.push(current);
        }
        current.end = item.at;
        const assessmentId = item.event?.assessmentId ?? item.trace?.assessmentId ?? null;
        if (assessmentId && !current.assessmentIds.includes(assessmentId)) current.assessmentIds.push(assessmentId);

        if (item.trace) {
            const t = item.trace;
            current.llmCalls += 1;
            current.costUsd += traceCostUsd(t);
            if (t.status !== "ok") current.failedCalls += 1;
            if (isCorrection(t)) current.corrections += 1;
            continue;
        }
        const e = item.event!;
        const last = current.steps[current.steps.length - 1];
        const grade = gradeOf(e.details);
        if (last && last.action === e.action && last.assessmentId === e.assessmentId) {
            last.count += 1;
            last.last = e.createdAt;
            if (grade !== null) last.grades.push(grade);
        } else {
            current.steps.push({
                action: e.action,
                assessmentId: e.assessmentId,
                count: 1,
                first: e.createdAt,
                last: e.createdAt,
                details: e.details,
                grades: grade === null ? [] : [grade],
            });
        }
    }
    return sessions.reverse();
}

// ─── Señales para mejorar la experiencia ──────────────────────────────────────

export type SessionSignal = { kind: "warning" | "info"; text: string };

const REVIEW_ACTIONS = new Set(["grading.reviewed", "grading.scores_edited", "grading.published"]);

/**
 * Lo que vale la pena mirar de una sesión: tropiezos (pauta leída varias veces,
 * correcciones fallidas, intentos de entrada fallidos) y cómo usó la propuesta
 * de la IA (exportar sin revisar ninguna nota).
 */
export function sessionSignals(s: UsageSession): SessionSignal[] {
    const signals: SessionSignal[] = [];
    const count = (action: string) => s.steps.filter((x) => x.action === action).reduce((n, x) => n + x.count, 0);

    const repeatedPauta = s.steps.filter((x) => x.action === "assessment.pauta_read" && x.count > 1);
    for (const x of repeatedPauta) signals.push({ kind: "warning", text: `Leyó la pauta ${x.count} veces seguidas` });

    const failedLogins = count("auth.login_failed");
    if (failedLogins > 0) signals.push({ kind: "warning", text: `${failedLogins} ${failedLogins === 1 ? "intento" : "intentos"} de entrada fallido${failedLogins === 1 ? "" : "s"}` });

    const failedGradings = count("grading.ai_failed");
    if (failedGradings > 0) signals.push({ kind: "warning", text: `${failedGradings} ${failedGradings === 1 ? "corrección falló" : "correcciones fallaron"}` });

    const gradedAt = s.steps.find((x) => x.action === "grading.ai")?.first;
    const exportStep = s.steps.find((x) => x.action === "export.excel" && gradedAt && x.first >= gradedAt);
    if (exportStep) {
        const reviewed = s.steps.some((x) => REVIEW_ACTIONS.has(x.action) && x.first <= exportStep.first);
        if (!reviewed) signals.push({ kind: "warning", text: "Exportó las notas sin revisar ninguna" });
    }

    const reviews = count("grading.reviewed") + count("grading.scores_edited");
    if (reviews > 0) signals.push({ kind: "info", text: `Revisó o editó ${reviews} ${reviews === 1 ? "corrección" : "correcciones"}` });
    return signals;
}
