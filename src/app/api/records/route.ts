import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function GET(request: NextRequest) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    try {
        const assessmentId = request.nextUrl.searchParams.get("assessmentId")
            ?? request.nextUrl.searchParams.get("evaluationId");

        const submissions = await prisma.submission.findMany({
            where: assessmentId ? { assessmentId } : undefined,
            include: {
                student: { select: { id: true, name: true, email: true } },
                grading: {
                    include: {
                        gradingDetails: {
                            include: {
                                rubricCriteria: { select: { id: true, name: true, maxScore: true } },
                            },
                        },
                    },
                },
            },
            orderBy: { submittedAt: "asc" },
        });

        return NextResponse.json({ success: true, records: submissions, submissions });
    } catch {
        return NextResponse.json({ success: false, error: "Error al listar submissions" }, { status: 500 });
    }
}
