import { describe, expect, it } from "vitest";
import { MAX_QUESTION_FEEDBACK_LENGTH, effectiveFeedback, feedbackWasEdited, finalFeedbackToSave } from "./questionFeedback";

describe("questionFeedback", () => {
    it("sin el campo no cambia nada", () => {
        expect(finalFeedbackToSave(undefined, "Bien.")).toBeUndefined();
        expect(finalFeedbackToSave(42, "Bien.")).toBeUndefined();
    });

    it("igual al de la IA (ignorando espacios) no guarda un comentario propio", () => {
        expect(finalFeedbackToSave("Bien.", "Bien.")).toBeNull();
        expect(finalFeedbackToSave("  Bien.\n", "Bien. ")).toBeNull();
        expect(finalFeedbackToSave(null, "Bien.")).toBeNull();
    });

    it("guarda el texto del profesor recortado, también vacío", () => {
        expect(finalFeedbackToSave("  Faltó justificar el paso 2. ", "Bien.")).toBe("Faltó justificar el paso 2.");
        expect(finalFeedbackToSave("   ", "Bien.")).toBe("");
    });

    it("acota el largo", () => {
        expect(finalFeedbackToSave("a".repeat(MAX_QUESTION_FEEDBACK_LENGTH + 50), "")).toHaveLength(MAX_QUESTION_FEEDBACK_LENGTH);
    });

    it("muestra el del profesor si existe, si no el de la IA", () => {
        expect(effectiveFeedback({ aiFeedback: "IA", finalFeedback: "Profesor" })).toBe("Profesor");
        expect(effectiveFeedback({ aiFeedback: "IA", finalFeedback: "" })).toBe("");
        expect(effectiveFeedback({ aiFeedback: "IA", finalFeedback: null })).toBe("IA");
        expect(effectiveFeedback({ aiFeedback: "IA" })).toBe("IA");
        expect(feedbackWasEdited({ finalFeedback: "" })).toBe(true);
        expect(feedbackWasEdited({ finalFeedback: null })).toBe(false);
    });
});
