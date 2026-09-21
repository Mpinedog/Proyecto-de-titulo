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

        // 10-sep-2026: si no se especifica professorId, el dueño del curso
        // es quien lo está creando (session.id) — antes buscaba "el primer
        // profesor disponible" con role PROFESSOR, lo que rompía la creación
        // de cursos para un ADMIN en una base limpia sin profesores todavía
        // (el ADMIN también puede actuar como profesor, ver [[sa-app]]).
        const professorId = (body?.professorId ?? "").toString().trim() || session.id;

        const course = await prisma.course.create({
            data: { name, code, semester, professorId },
            include: { professor: { select: { id: true, name: true } } },
        });

        return NextResponse.json({ success: true, course }, { status: 201 });
    } catch {
        return NextResponse.json({ success: false, error: "Error al crear curso" }, { status: 500 });
    }
}
