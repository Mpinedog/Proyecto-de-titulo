import type { DashboardRecord, AppGradingDetail } from "./types";

export type { DashboardRecord };

export function parseScore(record: DashboardRecord): number | null {
    if (!record.grading || record.grading.status === "PENDING") return null;
    return Number(record.grading.aiTotalScore);
}

export function parsePercentage(record: DashboardRecord): number | null {
    if (!record.grading || record.grading.status === "PENDING") return null;
    const score = Number(record.grading.aiTotalScore);
    const max = record.assessment ? Number(record.assessment.maxTotalScore) : 100;
    if (!max) return null;
    return Math.round((score / max) * 100);
}

export function parseNote(record: DashboardRecord): number | null {
    if (!record.grading?.aiGrade) return null;
    return Number(record.grading.aiGrade);
}

export function parseGeneralFeedback(record: DashboardRecord): string {
    return record.grading?.aiGeneralFeedback ?? "";
}

export type ParsedAnswer = {
    n: number;
    criteriaId: string;
    text: string;
    score: string;
    maxScore: string;
    status: string;
    feedback: string;
};

export function parseAnswers(record: DashboardRecord): ParsedAnswer[] {
    const details: AppGradingDetail[] = record.grading?.gradingDetails ?? [];
    return details.map((detail, index) => {
        const maxScore = detail.rubricCriteria ? Number(detail.rubricCriteria.maxScore) : 0;
        const aiScore = Number(detail.aiScore);
        const pct = maxScore > 0 ? aiScore / maxScore : 0;
        return {
            n: index + 1,
            criteriaId: detail.rubricCriteriaId,
            text: detail.rubricCriteria?.name ?? `Criterio ${index + 1}`,
            score: String(aiScore),
            maxScore: String(maxScore),
            status: pct >= 0.5 ? "Correcta" : "Incorrecta",
            feedback: detail.aiFeedback,
        };
    });
}

export function formatDate(value: Date): string {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

export function formatTime(value: Date): string {
    return new Intl.DateTimeFormat("es-CL", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    }).format(value);
}

export function formatStudentName(record: DashboardRecord): string {
    return record.student?.name ?? "Estudiante desconocido";
}

export function getExamStatus(record: DashboardRecord): "Completado" | "Procesando" {
    return record.grading ? "Completado" : "Procesando";
}
