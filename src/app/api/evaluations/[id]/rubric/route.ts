import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

type CriteriaInput = {
    name: string;
    maxScore: number;
    description?: string | null;
    referenceAnswer?: string | null;
};

export async function PUT(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    try {
        const { id } = await context.params;

        const assessment = await prisma.assessment.findUnique({ where: { id } });
        if (!assessment) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }

        const body = await request.json();
        const criterios: CriteriaInput[] = Array.isArray(body?.criterios) ? body.criterios : [];

        if (criterios.length === 0) {
            return NextResponse.json(
                { success: false, error: "Se requiere al menos un criterio" },
                { status: 400 },
            );
        }

        // El puntaje máximo de la evaluación se deriva de la pauta: suma de los criterios.
        const maxTotalScore = criterios.reduce((sum, c) => sum + Number(c.maxScore), 0);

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
                })),
            }),
            prisma.assessment.update({ where: { id }, data: { maxTotalScore } }),
        ]);

        const updated = await prisma.assessment.findUnique({
            where: { id },
            include: { rubricCriteria: { orderBy: { name: "asc" } } },
        });

        return NextResponse.json({ success: true, evaluation: updated });
    } catch {
        return NextResponse.json({ success: false, error: "Error al guardar rúbrica" }, { status: 500 });
    }
}
