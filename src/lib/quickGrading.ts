import type { RoutingDecision } from "./router";

// 06-nov-2026: corrección rápida (/admin/correccion-rapida). Lógica pura: las
// preguntas guardadas en la sesión y los ajustes que la corrección rápida
// permite sobre la ruta del Agente Router (dos pasos y herramientas). El resto
// del pipeline es el mismo de producción (quickGradingServer.ts).

export interface QuickCriterion {
    id: string;
    name: string;
    maxScore: number;
    description: string | null;
    referenceAnswer: string | null;
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * Preguntas de una sesión, desde la base o desde lo que editó el admin. Descarta
 * las sin nombre, deja el puntaje entre 0 y 1000 y repara ids y nombres
 * repetidos (el Grader identifica cada pregunta por su nombre exacto).
 */
export function parseCriteria(value: unknown): QuickCriterion[] {
    if (!Array.isArray(value)) return [];
    const out: QuickCriterion[] = [];
    const ids = new Set<string>();
    const names = new Set<string>();
    for (const raw of value) {
        if (!raw || typeof raw !== "object") continue;
        const r = raw as Record<string, unknown>;
        let name = text(r.name)?.slice(0, 120);
        if (!name) continue;
        for (let n = 2; names.has(name.toLowerCase()); n++) name = `${text(r.name)!.slice(0, 110)} (${n})`;
        names.add(name.toLowerCase());
        let id = text(r.id)?.slice(0, 40) ?? `q${out.length + 1}`;
        for (let n = out.length + 1; ids.has(id); n++) id = `q${n}`;
        ids.add(id);
        const score = Number(r.maxScore);
        out.push({
            id,
            name,
            maxScore: Number.isFinite(score) ? Math.min(1000, Math.max(0, Math.round(score * 100) / 100)) : 0,
            description: text(r.description),
            referenceAnswer: text(r.referenceAnswer),
        });
    }
    return out;
}

export const maxTotal = (criteria: QuickCriterion[]) => Math.round(criteria.reduce((n, c) => n + c.maxScore, 0) * 100) / 100;

/**
 * Aplica los ajustes de la corrección rápida sobre la ruta del Router: forzar
 * uno o dos pasos y prender o apagar las herramientas de cálculo (null = lo que
 * diga la política). Las herramientas siguen pidiendo dos pasos y Gemini.
 */
export function applyQuickOverrides(
    decision: RoutingDecision,
    policyTools: boolean,
    overrides: { twoStep: boolean | null; tools: boolean | null },
    // 06-nov-2026: si el modelo tiene adaptador de herramientas (supportsToolLoop en models.ts).
    toolsCapable: boolean,
): RoutingDecision {
    const notes: string[] = [];
    const twoStep = overrides.twoStep ?? decision.twoStep;
    if (overrides.twoStep !== null && overrides.twoStep !== decision.twoStep) {
        notes.push(`Corrección rápida: se corrige en ${twoStep ? "dos pasos" : "un paso"} (la política decía ${decision.twoStep ? "dos" : "uno"}).`);
    }
    const wantTools = overrides.tools ?? policyTools;
    const tools = wantTools && twoStep && toolsCapable;
    if (overrides.tools !== null && overrides.tools !== policyTools) {
        notes.push(`Corrección rápida: herramientas de cálculo ${overrides.tools ? "pedidas" : "apagadas"}.`);
    }
    if (wantTools && !tools && (overrides.tools !== null || overrides.twoStep !== null)) {
        notes.push(!twoStep ? "Las herramientas solo se usan en dos pasos: van sin ellas." : "Las herramientas solo funcionan con Gemini (o un modelo de Bedrock que las acepte): van sin ellas.");
    }
    return { ...decision, twoStep, tools, reasoning: notes.length ? `${decision.reasoning} ${notes.join(" ")}` : decision.reasoning };
}
