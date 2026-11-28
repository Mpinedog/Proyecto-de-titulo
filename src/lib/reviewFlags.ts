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

/** Sin revisar y con nota cerca del 4,0: revisar primero. */
export function needsPriorityReview(status: string | null | undefined, grade: number | null | undefined): boolean {
    return isUnreviewed(status) && isDoubtfulGrade(grade);
}

export const DOUBTFUL_RANGE_LABEL = "Cerca del 4,0";
export const DOUBTFUL_RANGE_HELP =
    "La nota de la IA quedó entre 3,5 y 4,5: medio punto de diferencia en el total puede cambiar el aprobado. Revísala primero.";
