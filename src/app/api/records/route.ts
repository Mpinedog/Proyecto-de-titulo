import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff, ownCoursesWhere } from "@/lib/authz";

export async function GET(request: NextRequest) {
    const auth = await requireStaff();
    if (!auth.ok) return auth.response;

    try {
        const assessmentId = request.nextUrl.searchParams.get("assessmentId")
            ?? request.nextUrl.searchParams.get("evaluationId");

        const submissions = await prisma.submission.findMany({
            // 26-sep-2026: solo entregas de los cursos del profesor.
            where: { ...(assessmentId ? { assessmentId } : {}), assessment: { course: ownCoursesWhere(auth.session) } },
            include: {
                student: { select: { id: true, name: true, email: true, rut: true } },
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
