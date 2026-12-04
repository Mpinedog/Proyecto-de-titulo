// 28-nov-2026: la nota de la IA es una propuesta. Antes de abrir la app a
// profesores, la página de la evaluación y el Excel dejan claro qué notas nadie
// revisó y cuáles conviene revisar primero.
//
// Rango de aprobación dudosa (acuerdo del 4-nov-2026, ver
// Memoria/Datos validacion 2026-11/RANGO_DUDOSO.md): una nota de la IA entre
// 3,5 y 4,5 queda cerca del 4,0 y un error de medio punto en el total cambia el
// aprobado. Con los 8 exámenes de Álgebra Lineal marca alrededor de un tercio de
// las pruebas y deja a la vista la mitad o más de los errores de aprobación.
// La confianza que declara el modelo no sirve para esto: en producción siempre
// viene entre 0,9 y 1,0.

export const DOUBTFUL_GRADE_MIN = 3.5;
export const DOUBTFUL_GRADE_MAX = 4.5;

/** Corrección de la IA que ningún profesor ha revisado ni publicado. */
export function isUnreviewed(status: string | null | undefined): boolean {
    return status === "AI_GRADED";
}

/** Nota dentro del rango de aprobación dudosa (3,5–4,5, ambos incluidos). */
export function isDoubtfulGrade(grade: number | null | undefined): boolean {
    if (grade == null || !Number.isFinite(grade)) return false;
    const g = Math.round(grade * 10) / 10;
    return g >= DOUBTFUL_GRADE_MIN && g <= DOUBTFUL_GRADE_MAX;
}

/**
 * 04-dic-2026: puntaje total igual o mayor al máximo de la evaluación (con
 * preguntas bonus puede pasarlo). En el examen de Antropología Médica 2026-20 la
 * IA puso 48/48 a 27 de 64 ensayos y la profesora, a 3: el puntaje máximo es
 * donde la IA esconde su indulgencia, y sin marca nadie lo revisaba primero.
 */
export function isMaxScore(totalScore: number | null | undefined, maxTotalScore: number | null | undefined): boolean {
    if (totalScore == null || maxTotalScore == null || !Number.isFinite(totalScore) || !(maxTotalScore > 0)) return false;
    return totalScore >= maxTotalScore - 1e-9;
}

export type PriorityReason = "cerca_del_4" | "puntaje_maximo";

export const PRIORITY_LABELS: Record<PriorityReason, string> = {
    cerca_del_4: "Cerca del 4,0",
    puntaje_maximo: "Puntaje máximo",
};

export const PRIORITY_HELP: Record<PriorityReason, string> = {
    cerca_del_4:
        "La nota de la IA quedó entre 3,5 y 4,5: medio punto de diferencia en el total puede cambiar el aprobado. Revísala primero.",
    puntaje_maximo:
        "La IA dio el puntaje máximo. Es donde más se equivoca hacia arriba: revisa que el alumno de verdad cumpla todo lo que pide la pauta.",
};

/** Por qué conviene revisar primero una nota de la IA sin revisar, o null si no hay motivo. */
export function priorityReviewReason(input: {
    status: string | null | undefined;
    grade: number | null | undefined;
    totalScore: number | null | undefined;
    maxTotalScore: number | null | undefined;
}): PriorityReason | null {
    if (!isUnreviewed(input.status)) return null;
    if (isDoubtfulGrade(input.grade)) return "cerca_del_4";
    if (isMaxScore(input.totalScore, input.maxTotalScore)) return "puntaje_maximo";
    return null;
}
