// 13-dic-2026: comentario por pregunta editable en la consola de revisión.
// La IA deja su comentario en GradingDetail.aiFeedback; si el profesor lo
// cambia, el suyo va a GradingDetail.finalFeedback y es el que se muestra y
// se exporta. NULL en finalFeedback = el profesor no lo tocó.

/** Largo máximo de un comentario por pregunta (el de la IA suele ser de 1 a 3 frases). */
export const MAX_QUESTION_FEEDBACK_LENGTH = 4000;

/**
 * Lo que se guarda en finalFeedback a partir de lo que mandó la consola:
 * - undefined: no vino el campo (p. ej., el modal de la evaluación), no se cambia.
 * - null: el texto es igual al de la IA, así que no hay comentario propio.
 * - el texto, recortado y acotado: el comentario del profesor. Puede ser
 *   vacío, si el profesor borró el comentario de la IA.
 */
export function finalFeedbackToSave(input: unknown, aiFeedback: string): string | null | undefined {
    if (input === undefined) return undefined;
    if (input === null) return null;
    if (typeof input !== "string") return undefined;
    const text = input.trim().slice(0, MAX_QUESTION_FEEDBACK_LENGTH);
    return text === aiFeedback.trim() ? null : text;
}

/** El comentario que vale para una pregunta: el del profesor si lo editó, si no el de la IA. */
export function effectiveFeedback(detail: { aiFeedback?: string | null; finalFeedback?: string | null }): string {
    return detail.finalFeedback ?? detail.aiFeedback ?? "";
}

/** Si el profesor cambió el comentario de la IA. */
export function feedbackWasEdited(detail: { finalFeedback?: string | null }): boolean {
    return detail.finalFeedback != null;
}
