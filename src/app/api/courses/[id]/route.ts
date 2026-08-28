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
        const course = await prisma.course.findUnique({
            where: { id },
            include: {
                professor: { select: { id: true, name: true, email: true } },
                assessments: {
                    include: {
                        _count: { select: { submissions: true, rubricCriteria: true } },
                        submissions: {
                            select: {
                                id: true,
                                grading: { select: { id: true, status: true, aiGrade: true, finalGrade: true } },
                            },
                        },
                    },
                    orderBy: { title: "asc" },
                },
                enrollments: {
                    include: { student: { select: { id: true, name: true, email: true } } },
                    orderBy: { student: { name: "asc" } },
                },
                materials: { orderBy: { title: "asc" } },
            },
        });
        if (!course) {
            return NextResponse.json({ success: false, error: "Curso no encontrado" }, { status: 404 });
        }
        return NextResponse.json({ success: true, course });
    } catch {
        return NextResponse.json({ success: false, error: "Error al obtener curso" }, { status: 500 });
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
        const name = (body?.name ?? "").toString().trim();

        if (!name) {
            return NextResponse.json({ success: false, error: "Nombre de curso requerido" }, { status: 400 });
        }

        const existing = await prisma.course.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ success: false, error: "Curso no encontrado" }, { status: 404 });
        }

        const data: { name: string; code?: string; semester?: string } = { name };
        if (body?.code) data.code = body.code.toString().trim();
        if (body?.semester) data.semester = body.semester.toString().trim();

        const course = await prisma.course.update({ where: { id }, data });
        return NextResponse.json({ success: true, course });
    } catch {
        return NextResponse.json({ success: false, error: "Error al actualizar curso" }, { status: 500 });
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

        const existing = await prisma.course.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ success: false, error: "Curso no encontrado" }, { status: 404 });
        }

        await prisma.course.delete({ where: { id } });
        return NextResponse.json({ success: true });
    } catch {
        return NextResponse.json({ success: false, error: "Error al eliminar curso" }, { status: 500 });
    }
}
