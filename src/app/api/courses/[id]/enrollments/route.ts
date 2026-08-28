import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function DELETE(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    try {
        const { id: courseId } = await context.params;

        const course = await prisma.course.findUnique({ where: { id: courseId } });
        if (!course) {
            return NextResponse.json({ success: false, error: "Curso no encontrado" }, { status: 404 });
        }

        const { count } = await prisma.enrollment.deleteMany({ where: { courseId } });
        return NextResponse.json({ success: true, deleted: count });
    } catch {
        return NextResponse.json({ success: false, error: "Error al eliminar inscripciones" }, { status: 500 });
    }
}
