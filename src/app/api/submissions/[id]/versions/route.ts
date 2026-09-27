import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function GET(
    _req: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

    const { id } = await context.params;

    const submission = await prisma.submission.findUnique({
        where: { id },
        select: {
            id: true,
            assessment: { select: { course: { select: { professorId: true } } } },
            grading: {
                select: {
                    id: true,
                    versions: {
                        orderBy: { versionNumber: "asc" },
                        select: {
                            id: true,
                            versionNumber: true,
                            modelUsed: true,
                            systemPrompt: true,
                            temperature: true,
                            examType: true,
                            extraContext: true,
                            totalScore: true,
                            grade: true,
                            generalFeedback: true,
                            confidenceScore: true,
                            promptTokens: true,
                            completionTokens: true,
                            executionTimeMs: true,
                            createdAt: true,
                            // 26-sep-2026: nota del profesor archivada en esta
                            // versión (ver src/lib/gradingReset.ts) y el
                            // razonamiento del Grader desde el registro de
                            // ejecuciones (src/lib/llmRun.ts).
                            auditedTotalScore: true,
                            auditedGrade: true,
                            auditedStatus: true,
                            traces: {
                                where: { agentRole: "Grader" },
                                select: { chainOfThought: true },
                                take: 1,
                            },
                            details: {
                                select: {
                                    id: true,
                                    score: true,
                                    feedback: true,
                                    rubricCriteria: { select: { id: true, name: true, maxScore: true } },
                                },
                            },
                        },
                    },
                },
            },
        },
    });

    if (!submission) {
        return NextResponse.json({ error: "Entrega no encontrada" }, { status: 404 });
    }

    const professorId = submission.assessment.course.professorId;
    if (session.role !== "ADMIN" && session.id !== professorId) {
        return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    return NextResponse.json({ versions: submission.grading?.versions ?? [] });
}
