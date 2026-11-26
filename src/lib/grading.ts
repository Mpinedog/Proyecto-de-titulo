const ONE_DECIMAL = 10;

function roundToOneDecimal(value: number): number {
    return Math.round(value * ONE_DECIMAL) / ONE_DECIMAL;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

// 03-oct-2026: exigencia por defecto = 50 %, que es la escala del curso
// (nota = 1 + 6 × puntaje / máximo: lineal de 1,0 a 7,0, con el 4,0 en la
// mitad del puntaje). Antes era 60 %. Cada evaluación puede fijar la suya
// (Assessment.aiPassingPct).
export const DEFAULT_PASSING_PCT = 50;

// Chilean scale helper: 1.0 to 7.0 with configurable passing requirement.
export function percentageToGrade(
    percentage: number,
    passingPercentage = DEFAULT_PASSING_PCT,
): number {
    const safePercentage = clamp(Number.isFinite(percentage) ? percentage : 0, 0, 100);
    const safePassing = clamp(Number.isFinite(passingPercentage) ? passingPercentage : DEFAULT_PASSING_PCT, 1, 99);

    if (safePercentage <= safePassing) {
        const grade = 1 + (3 * safePercentage) / safePassing;
        return roundToOneDecimal(clamp(grade, 1, 7));
    }

    const grade = 4 + (3 * (safePercentage - safePassing)) / (100 - safePassing);
    return roundToOneDecimal(clamp(grade, 1, 7));
}

// 26-nov-2026: preguntas de puntos extra (RubricCriteria.isBonus). El máximo de
// la evaluación es la suma de las preguntas normales; las bonus suman al
// puntaje del alumno, pero no al máximo, y percentageToGrade topa la nota en 7,0.
export function rubricMaxTotal(criteria: Array<{ maxScore: number | string | { toString(): string }; isBonus?: boolean | null }>): number {
    const total = criteria.filter((c) => !c.isBonus).reduce((sum, c) => sum + Number(c.maxScore), 0);
    return Math.round(total * 100) / 100;
}

export function rubricBonusTotal(criteria: Array<{ maxScore: number | string | { toString(): string }; isBonus?: boolean | null }>): number {
    const total = criteria.filter((c) => c.isBonus).reduce((sum, c) => sum + Number(c.maxScore), 0);
    return Math.round(total * 100) / 100;
}
