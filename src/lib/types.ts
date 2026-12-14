export type UserRole = "STUDENT" | "PROFESSOR" | "ADMIN";
export type GradingStatus = "PENDING" | "AI_GRADED" | "HUMAN_AUDITED" | "PUBLISHED";

export interface AppUser {
    id: string;
    name: string;
    email: string;
    role: UserRole;
    createdAt: Date;
}

export interface AppCourse {
    id: string;
    code: string;
    name: string;
    semester: string;
    professorId: string;
}

export interface AppAssessment {
    id: string;
    courseId: string;
    title: string;
    description: string | null;
    maxTotalScore: number;
    dueDate: Date | null;
}

export interface AppRubricCriteria {
    id: string;
    assessmentId: string;
    name: string;
    description: string | null;
    maxScore: number;
    referenceAnswer: string | null;
}

export interface AppGradingDetail {
    id: string;
    gradingId: string;
    rubricCriteriaId: string;
    aiScore: number;
    aiFeedback: string;
    finalScore: number | null;
    finalFeedback?: string | null;
    rubricCriteria?: AppRubricCriteria;
}

export interface AppGrading {
    id: string;
    submissionId: string;
    aiTotalScore: number;
    aiGrade: number | null;
    aiGeneralFeedback: string;
    finalTotalScore: number | null;
    finalGrade: number | null;
    finalGeneralFeedback: string | null;
    confidenceScore: number;
    status: GradingStatus;
    gradingDetails?: AppGradingDetail[];
}

export interface AppSubmission {
    id: string;
    assessmentId: string;
    studentId: string;
    fileUrl: string | null;
    submittedAt: Date;
    student?: Pick<AppUser, "id" | "name" | "email">;
    assessment?: AppAssessment & { course?: Pick<AppCourse, "id" | "name"> };
    grading?: AppGrading | null;
}

// Tipo legacy para las páginas del dashboard que usan parsers
export type DashboardRecord = AppSubmission;

export interface DashboardStats {
    totalExams: number;
    processedToday: number;
    averageScore: number;
    processingQueue: number;
}
