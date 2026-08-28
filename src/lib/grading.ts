const ONE_DECIMAL = 10;

function roundToOneDecimal(value: number): number {
    return Math.round(value * ONE_DECIMAL) / ONE_DECIMAL;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

// Chilean scale helper: 1.0 to 7.0 with configurable passing requirement.
export function percentageToGrade(
    percentage: number,
    passingPercentage = 60,
): number {
    const safePercentage = clamp(Number.isFinite(percentage) ? percentage : 0, 0, 100);
    const safePassing = clamp(Number.isFinite(passingPercentage) ? passingPercentage : 60, 1, 99);

    if (safePercentage <= safePassing) {
        const grade = 1 + (3 * safePercentage) / safePassing;
        return roundToOneDecimal(clamp(grade, 1, 7));
    }

    const grade = 4 + (3 * (safePercentage - safePassing)) / (100 - safePassing);
    return roundToOneDecimal(clamp(grade, 1, 7));
}
