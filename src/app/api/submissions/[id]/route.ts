import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { requireSubmissionAccess } from "@/lib/authz";
import { finalFeedbackToSave } from "@/lib/questionFeedback";

export async function GET(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    // 26-sep-2026: antes esta ruta no pedía sesión: cualquiera con el id de
    // una entrega veía la nota, el feedback y los datos del alumno.
    const { id } = await context.params;
    const auth = await requireSubmissionAccess(id);
    if (!auth.ok) return auth.response;

    try {
        const submission = await prisma.submission.findUnique({
            where: { id },
            include: {
                student: { select: { id: true, name: true, email: true } },
                assessment: {
                    include: {
                        course: { select: { id: true, name: true, code: true } },
                        // Legado: solo queda para mostrar el detalle de entregas
                        // calificadas antes de pasar a corrección holística.
                        rubricCriteria: true,
                    },
                },
                grading: {
                    include: {
                        gradingDetails: {
                            include: { rubricCriteria: true },
                        },
                        // 30-ago-2026: corrección holística — el prompt/pauta
                        // usados y el chain-of-thought del Grader ya no cuelgan
                        // de un GradingDetail, se leen de la última versión y
                        // del trace que cuelga directo de Grading. Ver
                        // "prompt usado para corregir" en la consola de auditoría.
                        versions: {
                            orderBy: { versionNumber: "desc" },
                            take: 1,
                            include: { routingPolicy: { select: { label: true } } },
                        },
                        traces: { orderBy: { createdAt: "desc" }, take: 10 },
                        auditedBy: { select: { id: true, name: true } },
                    },
                },
            },
        });

        if (!submission) {
            return NextResponse.json({ success: false, error: "Entrega no encontrada" }, { status: 404 });
        }

        return NextResponse.json({ success: true, submission });
    } catch {
        return NextResponse.json({ success: false, error: "Error al obtener entrega" }, { status: 500 });
    }
}

export async function PATCH(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const { id } = await context.params;
    const auth = await requireSubmissionAccess(id);
    if (!auth.ok) return auth.response;
    const session = auth.session;

    try {
        const body = await request.json() as {
            action: "approve" | "publish";
            finalTotalScore: number;
            finalGrade: number;
            finalGeneralFeedback: string;
            // finalFeedback (13-dic-2026): comentario de la pregunta editado en la
            // consola. Si no viene, el comentario guardado no cambia.
            criteriaScores?: { gradingDetailId: string; finalScore: number; finalFeedback?: string | null }[];
        };

        const submission = await prisma.submission.findUnique({
            where: { id },
            include: { grading: { include: { gradingDetails: { select: { id: true, aiFeedback: true } } } } },
        });

        if (!submission) {
            return NextResponse.json({ success: false, error: "Entrega no encontrada" }, { status: 404 });
        }

        const newStatus = body.action === "publish" ? "PUBLISHED" : "HUMAN_AUDITED";

        await prisma.$transaction(async (tx) => {
            if (submission.grading) {
                await tx.grading.update({
                    where: { id: submission.grading.id },
                    data: {
                        finalTotalScore: body.finalTotalScore,
                        finalGrade: body.finalGrade,
                        finalGeneralFeedback: body.finalGeneralFeedback,
                        status: newStatus,
                        auditedById: session.id,
                    },
                });
            } else {
                // Manual grading with no prior AI grading
                await tx.grading.create({
                    data: {
                        submissionId: id,
                        aiTotalScore: body.finalTotalScore,
                        aiGrade: body.finalGrade,
                        aiGeneralFeedback: body.finalGeneralFeedback ?? "",
                        finalTotalScore: body.finalTotalScore,
                        finalGrade: body.finalGrade,
                        finalGeneralFeedback: body.finalGeneralFeedback ?? "",
                        confidenceScore: 0,
                        status: newStatus,
                        auditedById: session.id,
                    },
                });
            }

            // Puntaje y comentario por pregunta. Solo se tocan las preguntas de
            // esta entrega: un id de otra corrección se ignora.
            if (body.criteriaScores?.length && submission.grading) {
                const details = new Map(submission.grading.gradingDetails.map((d) => [d.id, d]));
                for (const cs of body.criteriaScores) {
                    const detail = details.get(cs.gradingDetailId);
                    if (!detail) continue;
                    const finalFeedback = finalFeedbackToSave(cs.finalFeedback, detail.aiFeedback);
                    await tx.gradingDetail.update({
                        where: { id: detail.id },
                        data: {
                            finalScore: cs.finalScore,
                            ...(finalFeedback !== undefined ? { finalFeedback } : {}),
                        },
                    });
                }
            }
        });

        const updated = await prisma.submission.findUnique({
            where: { id },
            include: {
                grading: { include: { gradingDetails: true } },
                student: { select: { id: true, name: true } },
            },
        });

        await logActivity({
            userId: session.id,
            action: newStatus === "PUBLISHED" ? "grading.published" : "grading.reviewed",
            assessmentId: auth.submission.assessmentId,
            submissionId: id,
            details: { grade: body.finalGrade ?? null, score: body.finalTotalScore ?? null },
        });
        return NextResponse.json({ success: true, submission: updated });
    } catch {
        return NextResponse.json({ success: false, error: "Error al actualizar calificación" }, { status: 500 });
    }
}
