import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
    try {
        const courseId = request.nextUrl.searchParams.get("courseId");

        const evaluations = await prisma.evaluation.findMany({
            where: courseId ? { courseId } : undefined,
            orderBy: { createdAt: "asc" },
        });

        return NextResponse.json({ success: true, evaluations });
    } catch {
        return NextResponse.json({ success: false, error: "Error al listar evaluaciones" }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const courseId = (body?.courseId ?? "").toString();
        const name = (body?.name ?? "").toString().trim();

        if (!courseId || !name) {
            return NextResponse.json(
                { success: false, error: "courseId y nombre de evaluacion son requeridos" },
                { status: 400 },
            );
        }

        const evaluation = await prisma.evaluation.create({
            data: {
                courseId,
                name,
            },
        });

        return NextResponse.json({ success: true, evaluation }, { status: 201 });
    } catch {
        return NextResponse.json({ success: false, error: "Error al crear evaluacion" }, { status: 500 });
    }
}
