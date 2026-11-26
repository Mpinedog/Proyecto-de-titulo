import { describe, expect, it } from "vitest";
import { DEFAULT_PASSING_PCT, percentageToGrade, rubricBonusTotal, rubricMaxTotal } from "./grading";

// Escala chilena 1,0–7,0. Con exigencia 50 % (la del curso) la nota es
// lineal: nota = 1 + 6 × porcentaje / 100.
describe("percentageToGrade", () => {
    it("usa 50 % de exigencia por defecto", () => {
        expect(DEFAULT_PASSING_PCT).toBe(50);
    });

    it("da 1,0 con 0 %, 4,0 en la exigencia y 7,0 con 100 %", () => {
        expect(percentageToGrade(0)).toBe(1);
        expect(percentageToGrade(50)).toBe(4);
        expect(percentageToGrade(100)).toBe(7);
    });

    it("con exigencia 50 % coincide con 1 + 6 × p / 100", () => {
        for (const p of [10, 25, 33.3, 47, 62.5, 75, 90]) {
            const esperado = Math.round((1 + (6 * p) / 100) * 10) / 10;
            expect(percentageToGrade(p)).toBe(esperado);
        }
    });

    it("con exigencia 60 % el 4,0 queda en 60 % y la escala es lineal por tramos", () => {
        expect(percentageToGrade(60, 60)).toBe(4);
        expect(percentageToGrade(30, 60)).toBe(2.5);
        expect(percentageToGrade(80, 60)).toBe(5.5);
        expect(percentageToGrade(100, 60)).toBe(7);
    });

    it("redondea a un decimal", () => {
        expect(percentageToGrade(33.33)).toBe(3);
        expect(percentageToGrade(51)).toBe(4.1);
    });

    it("acota porcentajes fuera de rango y valores no numéricos", () => {
        expect(percentageToGrade(-10)).toBe(1);
        expect(percentageToGrade(150)).toBe(7);
        expect(percentageToGrade(Number.NaN)).toBe(1);
        expect(percentageToGrade(50, Number.NaN)).toBe(4);
    });
});

// 26-nov-2026: preguntas de puntos extra.
describe("preguntas bonus", () => {
    const criteria = [
        { maxScore: 60 },
        { maxScore: "40" },
        { maxScore: 10, isBonus: true },
    ];

    it("el máximo de la prueba no incluye las preguntas bonus", () => {
        expect(rubricMaxTotal(criteria)).toBe(100);
        expect(rubricBonusTotal(criteria)).toBe(10);
    });

    it("con bonus el puntaje puede pasar del máximo, pero la nota queda en 7,0", () => {
        expect(percentageToGrade((105 / 100) * 100, 50)).toBe(7);
        expect(percentageToGrade((45 / 100) * 100, 50)).toBe(3.7);
    });
});
