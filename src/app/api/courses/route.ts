import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
    try {
        const courses = await prisma.course.findMany({
            orderBy: { createdAt: "asc" },
        });

        return NextResponse.json({ success: true, courses });
    } catch {
        return NextResponse.json({ success: false, error: "Error al listar cursos" }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const name = (body?.name ?? "").toString().trim();

        if (!name) {
            return NextResponse.json({ success: false, error: "Nombre de curso requerido" }, { status: 400 });
        }

        const course = await prisma.course.create({
            data: { name },
        });

        return NextResponse.json({ success: true, course }, { status: 201 });
    } catch {
        return NextResponse.json({ success: false, error: "Error al crear curso" }, { status: 500 });
    }
}
