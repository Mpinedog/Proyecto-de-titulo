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
