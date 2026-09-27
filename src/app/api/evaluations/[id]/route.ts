import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function GET(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    try {
        const { id } = await context.params;
        const assessment = await prisma.assessment.findUnique({
            where: { id },
            include: {
                course: {
                    include: {
                        enrollments: {
                            include: { student: { select: { id: true, name: true, email: true } } },
                            orderBy: { student: { name: "asc" } },
                        },
                    },
                },
                rubricCriteria: { orderBy: { name: "asc" } },
                // 27-sep-2026: para que "Ingresar exámenes" avise cuando un
                // alumno ya tiene una entrega (y su estado/nota) antes de
                // reemplazarla.
                submissions: {
                    select: {
                        studentId: true,
                        fileUrl: true,
                        grading: { select: { status: true, finalGrade: true, aiGrade: true } },
                    },
                },
            },
        });
        if (!assessment) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }
        return NextResponse.json({ success: true, evaluation: assessment });
    } catch {
        return NextResponse.json({ success: false, error: "Error al obtener evaluación" }, { status: 500 });
    }
}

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
        const body = await request.json();
        const title = (body?.title ?? body?.name ?? "").toString().trim();

        if (!title) {
            return NextResponse.json({ success: false, error: "Título de evaluación requerido" }, { status: 400 });
        }

        const existing = await prisma.assessment.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }

        const data: Record<string, unknown> = { title };
        if (body?.description !== undefined) data.description = body.description || null;
        if (body?.maxTotalScore != null) data.maxTotalScore = Number(body.maxTotalScore);
        if (body?.rubricFileUrl !== undefined) data.rubricFileUrl = body.rubricFileUrl ?? null;
        // AI config fields
        if (body?.aiExamType !== undefined) data.aiExamType = body.aiExamType || null;
        if (body?.aiTemperature !== undefined) data.aiTemperature = body.aiTemperature != null ? Number(body.aiTemperature) : null;
        if (body?.aiPassingPct !== undefined) data.aiPassingPct = body.aiPassingPct != null ? Number(body.aiPassingPct) : null;
        if (body?.aiSystemPrompt !== undefined) data.aiSystemPrompt = body.aiSystemPrompt || null;
        if (body?.aiExtraContext !== undefined) data.aiExtraContext = body.aiExtraContext || null;
        if (body?.aiModel !== undefined) data.aiModel = body.aiModel || null;

        const updated = await prisma.assessment.update({ where: { id }, data });
        return NextResponse.json({ success: true, evaluation: updated });
    } catch {
        return NextResponse.json({ success: false, error: "Error al actualizar evaluación" }, { status: 500 });
    }
}

export async function DELETE(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    try {
        const { id } = await context.params;

        const existing = await prisma.assessment.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }

        await prisma.assessment.delete({ where: { id } });
        return NextResponse.json({ success: true });
    } catch {
        return NextResponse.json({ success: false, error: "Error al eliminar evaluación" }, { status: 500 });
    }
}
