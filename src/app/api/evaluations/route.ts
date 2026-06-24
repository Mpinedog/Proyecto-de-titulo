import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
    try {
        const courseId = request.nextUrl.searchParams.get("courseId");

        const assessments = await prisma.assessment.findMany({
            where: courseId ? { courseId } : undefined,
            include: {
                _count: {
                    select: { submissions: true, rubricCriteria: true },
                },
            },
            orderBy: { title: "asc" },
        });

        return NextResponse.json({ success: true, evaluations: assessments });
    } catch {
        return NextResponse.json({ success: false, error: "Error al listar evaluaciones" }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const courseId = (body?.courseId ?? "").toString();
        const title = (body?.title ?? body?.name ?? "").toString().trim();
        const description = (body?.description ?? "").toString().trim() || null;
        const maxTotalScore = body?.maxTotalScore != null ? Number(body.maxTotalScore) : 100;

        if (!courseId || !title) {
            return NextResponse.json(
                { success: false, error: "courseId y título de evaluación son requeridos" },
                { status: 400 },
            );
        }

        const assessment = await prisma.assessment.create({
            data: { courseId, title, description, maxTotalScore },
        });

        return NextResponse.json({ success: true, evaluation: assessment }, { status: 201 });
    } catch {
        return NextResponse.json({ success: false, error: "Error al crear evaluación" }, { status: 500 });
    }
}
