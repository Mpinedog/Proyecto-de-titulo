import { describe, expect, it } from "vitest";
import { isDoubtfulGrade, isMaxScore, isUnreviewed, priorityReviewReason } from "./reviewFlags";

describe("reviewFlags", () => {
    it("solo AI_GRADED cuenta como sin revisar", () => {
        expect(isUnreviewed("AI_GRADED")).toBe(true);
        for (const s of ["HUMAN_AUDITED", "PUBLISHED", "PENDING", null, undefined]) expect(isUnreviewed(s)).toBe(false);
    });

    it("rango dudoso 3,5–4,5 con los bordes incluidos (redondeado a un decimal)", () => {
        expect(isDoubtfulGrade(3.5)).toBe(true);
        expect(isDoubtfulGrade(4.0)).toBe(true);
        expect(isDoubtfulGrade(4.5)).toBe(true);
        expect(isDoubtfulGrade(4.54)).toBe(true);
        expect(isDoubtfulGrade(3.44)).toBe(false);
        expect(isDoubtfulGrade(4.6)).toBe(false);
        expect(isDoubtfulGrade(null)).toBe(false);
        expect(isDoubtfulGrade(Number.NaN)).toBe(false);
    });

    it("puntaje máximo: igual o mayor al máximo (con bonus puede pasarlo)", () => {
        expect(isMaxScore(48, 48)).toBe(true);
        expect(isMaxScore(50, 48)).toBe(true);
        expect(isMaxScore(47.5, 48)).toBe(false);
        expect(isMaxScore(null, 48)).toBe(false);
        expect(isMaxScore(10, 0)).toBe(false);
        expect(isMaxScore(10, null)).toBe(false);
    });

    it("revisar primero: sin revisar y cerca del 4,0 o con puntaje máximo", () => {
        const r = (status: string, grade: number, totalScore: number) => priorityReviewReason({ status, grade, totalScore, maxTotalScore: 48 });
        expect(r("AI_GRADED", 3.9, 23)).toBe("cerca_del_4");
        expect(r("AI_GRADED", 7.0, 48)).toBe("puntaje_maximo");
        expect(r("AI_GRADED", 6.2, 43)).toBeNull();
        expect(r("HUMAN_AUDITED", 3.9, 23)).toBeNull();
        expect(r("PUBLISHED", 7.0, 48)).toBeNull();
        // Si las dos aplican (escala con exigencia muy alta), manda la del aprobado.
        expect(priorityReviewReason({ status: "AI_GRADED", grade: 4.5, totalScore: 10, maxTotalScore: 10 })).toBe("cerca_del_4");
    });
});
