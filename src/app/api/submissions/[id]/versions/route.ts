import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { courseAccess } from "@/lib/authz";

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
            assessment: { select: { course: { select: { professorId: true, collaborators: { select: { userId: true } } } } } },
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
                            // 27-sep-2026: ruta del Router con que se corrigió
                            // (examType queda solo en versiones anteriores).
                            examType: true,
                            subjectCategory: true,
                            thinkingMode: true,
                            effort: true,
                            routingPolicy: { select: { label: true } },
                            extraContext: true,
                            totalScore: true,
                            grade: true,
                            generalFeedback: true,
                            confidenceScore: true,
                            promptTokens: true,
                            completionTokens: true,
                            executionTimeMs: true,
                            createdAt: true,
                            // 27-nov-2026: transcripción sobre la que corrigió (dos pasos),
                            // para ver en el historial si una re-transcripción perdió contenido.
                            transcriptionUsed: true,
                            transcriptionEdited: true,
                            // 26-sep-2026: nota del profesor archivada en esta
                            // versión (ver src/lib/gradingReset.ts) y el
                            // razonamiento del Grader desde el registro de
                            // ejecuciones (src/lib/llmRun.ts).
                            auditedTotalScore: true,
                            auditedGrade: true,
                            auditedStatus: true,
                            traces: {
                                where: { agentRole: { in: ["Grader", "Router"] } },
                                select: { agentRole: true, chainOfThought: true, thinking: true, notes: true },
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

    const { professorId, collaborators } = submission.assessment.course;
    if (!courseAccess(session, { professorId, collaboratorIds: collaborators.map((c) => c.userId) })) {
        return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    return NextResponse.json({ versions: submission.grading?.versions ?? [] });
}
