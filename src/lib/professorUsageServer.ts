import { prisma } from "./prisma";
import { ensureModelCatalog } from "./bedrockCatalog";
import {
    buildSessions,
    summarizeBudget,
    traceCostUsd,
    usageByAgent,
    usageByAssessment,
    type AgentUsage,
    type AssessmentUsage,
    type Budget,
    type UsageSession,
} from "./professorUsage";

// 04-dic-2026: consultas de la ficha de uso (ver professorUsage.ts). La usan la
// ficha del ADMIN (/admin/profesores/[id]) y la pestaña «Uso de IA» de cada
// profesor (/uso), así las dos muestran exactamente lo mismo.

const REVIEWED = new Set(["HUMAN_AUDITED", "PUBLISHED"]);

export type ProfessorUsageData = {
    user: {
        id: string;
        name: string;
        email: string;
        role: string;
        createdAt: Date;
        lastSeenAt: Date | null;
        correctionLimit: number | null;
        costLimitUsd: number | null;
    };
    budget: Budget;
    byAgent: AgentUsage[];
    byAssessment: AssessmentUsage[];
    sessions: UsageSession[];
    /** «Curso · evaluación» de las evaluaciones que siguen existiendo. */
    titleOf: Record<string, string>;
    /** Notas que hay hoy por evaluación y cuántas revisó o publicó un profesor. */
    reviewOf: Record<string, { total: number; reviewed: number }>;
    /** Entradas a la app (inicios de sesión y vueltas tras un rato). */
    visits: number;
};

/** null si el usuario no existe o es un alumno. */
export async function loadProfessorUsage(userId: string): Promise<ProfessorUsageData | null> {
    await ensureModelCatalog();
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
            id: true, name: true, email: true, role: true, createdAt: true, lastSeenAt: true,
            correctionLimit: true, costLimitUsd: true,
        },
    });
    if (!user || user.role === "STUDENT") return null;

    const [traces, events] = await Promise.all([
        // El gasto de los cursos a su cargo: el que cuenta para su tope (correctionLimit.ts).
        prisma.evaluationTrace.findMany({
            where: { professorId: userId, agentRole: { not: "Router" } },
            orderBy: { createdAt: "asc" },
            select: {
                createdAt: true, agentRole: true, status: true, errorMessage: true, modelUsed: true,
                promptTokens: true, completionTokens: true, cacheCreationTokens: true, cacheReadTokens: true,
                assessmentId: true,
            },
        }),
        prisma.activityEvent.findMany({
            where: { userId },
            orderBy: { createdAt: "asc" },
            select: { createdAt: true, action: true, assessmentId: true, details: true },
        }),
    ]);

    const costUsedUsd = traces.reduce((s, t) => s + traceCostUsd(t), 0);
    const correctionsUsed = traces.filter((t) => t.agentRole === "Grader" && t.status === "ok").length;
    const budget = summarizeBudget({ costUsedUsd, costLimitUsd: user.costLimitUsd, correctionsUsed, correctionLimit: user.correctionLimit });
    const byAgent = usageByAgent(traces);
    const byAssessment = usageByAssessment(traces);
    const sessions = buildSessions(events, traces);

    const assessmentIds = [...new Set([
        ...byAssessment.map((a) => a.assessmentId),
        ...sessions.flatMap((s) => s.assessmentIds),
    ].filter((x): x is string => !!x))];
    const [assessments, gradings] = await Promise.all([
        prisma.assessment.findMany({
            where: { id: { in: assessmentIds } },
            select: { id: true, title: true, course: { select: { name: true } } },
        }),
        prisma.grading.findMany({
            where: { submission: { assessmentId: { in: assessmentIds } } },
            select: { status: true, submission: { select: { assessmentId: true } } },
        }),
    ]);
    const titleOf: Record<string, string> = {};
    for (const a of assessments) titleOf[a.id] = `${a.course.name} · ${a.title}`;
    const reviewOf: Record<string, { total: number; reviewed: number }> = {};
    for (const g of gradings) {
        const r = (reviewOf[g.submission.assessmentId] ??= { total: 0, reviewed: 0 });
        r.total += 1;
        if (REVIEWED.has(g.status)) r.reviewed += 1;
    }

    return {
        user,
        budget,
        byAgent,
        byAssessment,
        sessions,
        titleOf,
        reviewOf,
        visits: events.filter((e) => e.action === "session.visit" || e.action === "auth.login").length,
    };
}
