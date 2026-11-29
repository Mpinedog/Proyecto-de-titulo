// 29-nov-2026: tope de gasto en IA por profesor, antes de abrir la app a
// profesores (bloqueante 3 del plan). El límite que había contaba correcciones;
// ahora además se corta por costo: la suma de todas las llamadas a un LLM de los
// cursos a cargo del profesor (Grader, Agente de pauta e Ingesta, también las
// fallidas, porque igual se pagan), con los precios del catálogo de models.ts.
// El tope es del profesor a cargo del curso (Course.professorId), no de quien
// corrige: los profesores con acceso gastan el cupo del curso.
// Funciones puras: la consulta a la base vive en correctionLimit.ts.

import { estimateCostUsd, type TokenUsage } from "./models";

/** Tope con el que parte cada profesor nuevo (y los que ya existían el 29-nov-2026). */
export const DEFAULT_PROFESSOR_COST_LIMIT_USD = 1;

/** Tokens de un modelo sumados (el costo es lineal, así que sumar por modelo es exacto). */
export type ModelUsage = TokenUsage & { modelUsed: string };

/** Costo estimado de todas las llamadas. Un modelo fuera del catálogo cuenta 0. */
export function usageCostUsd(rows: ModelUsage[]): number {
    return rows.reduce((sum, r) => sum + (estimateCostUsd(r.modelUsed, r) ?? 0), 0);
}

export function formatUsd(n: number): string {
    return `US$ ${n.toFixed(2).replace(".", ",")}`;
}

export type LimitState = {
    correctionsUsed: number;
    correctionLimit: number | null;
    costUsedUsd: number;
    costLimitUsd: number | null;
};

export type LimitDecision = {
    allowed: boolean;
    reason: "corrections" | "cost" | null;
    /** Mensaje para el profesor cuando no se puede seguir. */
    message: string | null;
};

export function evaluateLimits(s: LimitState): LimitDecision {
    if (s.correctionLimit !== null && s.correctionsUsed >= s.correctionLimit) {
        return {
            allowed: false,
            reason: "corrections",
            message: `Límite de correcciones IA alcanzado (${s.correctionsUsed}/${s.correctionLimit}). Contacta al administrador para ampliar el límite.`,
        };
    }
    if (s.costLimitUsd !== null && s.costUsedUsd >= s.costLimitUsd) {
        return {
            allowed: false,
            reason: "cost",
            message: `Se alcanzó el tope de gasto en IA del profesor a cargo del curso (${formatUsd(s.costUsedUsd)} de ${formatUsd(s.costLimitUsd)}). Contacta al administrador para ampliarlo.`,
        };
    }
    return { allowed: true, reason: null, message: null };
}
