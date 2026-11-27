import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { requireStaff, requireCourseAccess, ownCoursesWhere } from "@/lib/authz";

export async function GET(request: NextRequest) {
    const auth = await requireStaff();
    if (!auth.ok) return auth.response;

    try {
        const courseId = request.nextUrl.searchParams.get("courseId");

        // 26-sep-2026: solo evaluaciones de los cursos del profesor.
        const assessments = await prisma.assessment.findMany({
            where: { ...(courseId ? { courseId } : {}), course: ownCoursesWhere(auth.session) },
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
    const staff = await requireStaff();
    if (!staff.ok) return staff.response;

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

        const courseAccess = await requireCourseAccess(courseId);
        if (!courseAccess.ok) return courseAccess.response;

        const assessment = await prisma.assessment.create({
            data: { courseId, title, description, maxTotalScore },
        });

        await logActivity({ userId: staff.session.id, action: "assessment.created", courseId, assessmentId: assessment.id, details: { title } });
        return NextResponse.json({ success: true, evaluation: assessment }, { status: 201 });
    } catch {
        return NextResponse.json({ success: false, error: "Error al crear evaluación" }, { status: 500 });
    }
}
