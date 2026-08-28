import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    try {
        const { id: courseId } = await context.params;
        const body = await request.json() as { title: string; fileUrl: string };

        if (!body.title?.trim() || !body.fileUrl?.trim()) {
            return NextResponse.json({ success: false, error: "Título y archivo requeridos" }, { status: 400 });
        }

        const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true } });
        if (!course) {
            return NextResponse.json({ success: false, error: "Curso no encontrado" }, { status: 404 });
        }

        const material = await prisma.courseMaterial.create({
            data: { courseId, title: body.title.trim(), fileUrl: body.fileUrl.trim() },
        });

        return NextResponse.json({ success: true, material });
    } catch (e) {
        console.error(e);
        return NextResponse.json({ success: false, error: "Error al crear material" }, { status: 500 });
    }
}
