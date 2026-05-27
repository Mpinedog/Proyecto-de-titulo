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
            return NextResponse.json({ success: false, error: "Nombre de curso requerido" }, { status: 400 });
        }

        const existingCourse = await prisma.course.findUnique({ where: { id } });
        if (!existingCourse) {
            return NextResponse.json({ success: false, error: "Curso no encontrado" }, { status: 404 });
        }

        const updatedCourse = await prisma.course.update({
            where: { id },
            data: { name },
        });

        return NextResponse.json({ success: true, course: updatedCourse });
    } catch {
        return NextResponse.json({ success: false, error: "Error al actualizar curso" }, { status: 500 });
    }
}

export async function DELETE(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    try {
        const { id } = await context.params;

        const existingCourse = await prisma.course.findUnique({ where: { id } });
        if (!existingCourse) {
            return NextResponse.json({ success: false, error: "Curso no encontrado" }, { status: 404 });
        }

        await prisma.course.delete({ where: { id } });
        return NextResponse.json({ success: true });
    } catch {
        return NextResponse.json({ success: false, error: "Error al eliminar curso" }, { status: 500 });
    }
}
