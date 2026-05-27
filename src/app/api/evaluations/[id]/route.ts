import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function PUT(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    try {
        const { id } = await context.params;
        const body = await request.json();
        const name = (body?.name ?? "").toString().trim();

        if (!name) {
            return NextResponse.json({ success: false, error: "Nombre de evaluacion requerido" }, { status: 400 });
        }

        const existingEvaluation = await prisma.evaluation.findUnique({ where: { id } });
        if (!existingEvaluation) {
            return NextResponse.json({ success: false, error: "Evaluacion no encontrada" }, { status: 404 });
        }

        const updatedEvaluation = await prisma.evaluation.update({
            where: { id },
            data: { name },
        });

        return NextResponse.json({ success: true, evaluation: updatedEvaluation });
    } catch {
        return NextResponse.json({ success: false, error: "Error al actualizar evaluacion" }, { status: 500 });
    }
}

export async function DELETE(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    try {
        const { id } = await context.params;

        const existingEvaluation = await prisma.evaluation.findUnique({ where: { id } });
        if (!existingEvaluation) {
            return NextResponse.json({ success: false, error: "Evaluacion no encontrada" }, { status: 404 });
        }

        await prisma.evaluation.delete({ where: { id } });
        return NextResponse.json({ success: true });
    } catch {
        return NextResponse.json({ success: false, error: "Error al eliminar evaluacion" }, { status: 500 });
    }
}
