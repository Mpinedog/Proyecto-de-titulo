import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function GET() {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    try {
        const courses = await prisma.course.findMany({
            include: {
                professor: { select: { id: true, name: true } },
                _count: {
                    select: {
                        assessments: true,
                        enrollments: true,
                    },
                },
            },
            orderBy: { name: "asc" },
        });
        return NextResponse.json({ success: true, courses });
    } catch {
        return NextResponse.json({ success: false, error: "Error al listar cursos" }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    try {
        const body = await request.json();
        const name = (body?.name ?? "").toString().trim();
        const code = (body?.code ?? "").toString().trim() || name.slice(0, 6).toUpperCase().replace(/\s/g, "");
        const semester = (body?.semester ?? "2025-1").toString().trim();

        if (!name) {
            return NextResponse.json({ success: false, error: "Nombre de curso requerido" }, { status: 400 });
        }

        // Usa el primer profesor disponible si no se especifica
        let professorId = (body?.professorId ?? "").toString().trim();
        if (!professorId) {
            const professor = await prisma.user.findFirst({ where: { role: "PROFESSOR" } });
            if (!professor) {
                return NextResponse.json(
                    { success: false, error: "No hay profesores registrados en el sistema" },
                    { status: 400 },
                );
            }
            professorId = professor.id;
        }

        const course = await prisma.course.create({
            data: { name, code, semester, professorId },
            include: { professor: { select: { id: true, name: true } } },
        });

        return NextResponse.json({ success: true, course }, { status: 201 });
    } catch {
        return NextResponse.json({ success: false, error: "Error al crear curso" }, { status: 500 });
    }
}
