import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { requireAssessmentAccess } from "@/lib/authz";
import { rubricMaxTotal } from "@/lib/grading";
import { sortCriteria } from "@/lib/criteriaOrder";

type CriteriaInput = {
    name: string;
    maxScore: number;
    description?: string | null;
    referenceAnswer?: string | null;
    isBonus?: boolean;
};

export async function PUT(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const { id } = await context.params;
    const auth = await requireAssessmentAccess(id);
    if (!auth.ok) return auth.response;

    try {
        const body = await request.json();
        const criterios: CriteriaInput[] = Array.isArray(body?.criterios) ? body.criterios : [];

        if (criterios.length === 0) {
            return NextResponse.json(
                { success: false, error: "Se requiere al menos un criterio" },
                { status: 400 },
            );
        }

        if (criterios.every((c) => c.isBonus)) {
            return NextResponse.json(
                { success: false, error: "Al menos una pregunta tiene que contar para el puntaje máximo (no todas pueden ser bonus)" },
                { status: 400 },
            );
        }

        // El puntaje máximo de la evaluación se deriva de la pauta: suma de los
        // criterios, sin las preguntas de puntos extra.
        const maxTotalScore = rubricMaxTotal(criterios);

        // Reemplaza todos los criterios de la evaluación en una transacción
        await prisma.$transaction([
            prisma.rubricCriteria.deleteMany({ where: { assessmentId: id } }),
            prisma.rubricCriteria.createMany({
                data: criterios.map((c) => ({
                    assessmentId: id,
                    name: String(c.name).trim(),
                    maxScore: Number(c.maxScore),
                    description: c.description ?? null,
                    referenceAnswer: c.referenceAnswer ?? null,
                    isBonus: c.isBonus === true,
                })),
            }),
            prisma.assessment.update({ where: { id }, data: { maxTotalScore } }),
        ]);

        const updated = await prisma.assessment.findUnique({
            where: { id },
            include: { rubricCriteria: true },
        });

        await logActivity({
            userId: auth.session.id,
            action: "assessment.rubric_saved",
            courseId: auth.assessment.courseId,
            assessmentId: id,
            details: { questions: updated?.rubricCriteria.length ?? 0 },
        });
        return NextResponse.json({ success: true, evaluation: updated && { ...updated, rubricCriteria: sortCriteria(updated.rubricCriteria) } });
    } catch {
        return NextResponse.json({ success: false, error: "Error al guardar rúbrica" }, { status: 500 });
    }
}
