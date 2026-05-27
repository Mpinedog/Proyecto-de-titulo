// Tipos compartidos para toda la aplicación

export type ExamStatus = "pending" | "processing" | "transcribed" | "evaluated" | "completed" | "error";

export interface Exam {
    id: string;
    courseId: string;
    evaluationId: string;
    studentName: string;
    studentLastName: string;
    fileName: string;
    status: ExamStatus;
    createdAt: Date;
    updatedAt: Date;
    rawImage?: string;
}

export interface ProcessingResult {
    examId: string;
    ocrText: string;
    correctedText: string;
    processedAt: Date;
    confidence: number;
}

export interface EvaluationResult {
    examId: string;
    totalScore: number;
    maxScore: number;
    percentage: number;
    feedback: string;
    answers: AnswerEvaluation[];
    evaluatedAt: Date;
}

export interface AnswerEvaluation {
    questionNumber: number;
    studentAnswer: string;
    isCorrect: boolean;
    score: number;
    maxScore: number;
    feedback: string;
}

export interface Course {
    id: string;
    name: string;
    code: string;
    description?: string;
}

export interface Evaluation {
    id: string;
    courseId: string;
    name: string;
    description?: string;
    totalQuestions: number;
}

export interface DashboardStats {
    totalExams: number;
    processedToday: number;
    averageScore: number;
    processingQueue: number;
}
