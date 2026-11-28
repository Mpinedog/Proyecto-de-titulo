import { describe, expect, it } from "vitest";
import { isDoubtfulGrade, isUnreviewed, needsPriorityReview } from "./reviewFlags";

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

    it("revisar primero = sin revisar y cerca del 4,0", () => {
        expect(needsPriorityReview("AI_GRADED", 3.9)).toBe(true);
        expect(needsPriorityReview("HUMAN_AUDITED", 3.9)).toBe(false);
        expect(needsPriorityReview("AI_GRADED", 6.2)).toBe(false);
    });
});
