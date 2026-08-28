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
        const { id: courseId } = await context.params;

        const [assessments, enrollments] = await Promise.all([
            prisma.assessment.findMany({
                where: { courseId },
                select: {
                    id: true,
                    title: true,
                    maxTotalScore: true,
                    submissions: {
                        select: {
                            studentId: true,
                            grading: {
                                select: { finalGrade: true, aiGrade: true, status: true },
                            },
                        },
                    },
                },
                orderBy: { title: "asc" },
            }),
            prisma.enrollment.findMany({
                where: { courseId },
                select: {
                    studentId: true,
                    student: { select: { id: true, name: true, email: true } },
                },
                orderBy: { student: { name: "asc" } },
            }),
        ]);

        // grade entry per student per assessment
        type GradeEntry = { grade: number | null; status: string };
        const gradeMap: Record<string, Record<string, GradeEntry | null>> = {};
        for (const e of enrollments) gradeMap[e.studentId] = {};

        for (const a of assessments) {
            for (const sub of a.submissions) {
                if (!(sub.studentId in gradeMap)) continue;
                const g = sub.grading;
                gradeMap[sub.studentId][a.id] = g
                    ? {
                        grade: g.finalGrade != null
                            ? Number(g.finalGrade)
                            : g.aiGrade != null ? Number(g.aiGrade) : null,
                        status: g.status,
                    }
                    : { grade: null, status: "PENDING" };
            }
        }

        // per-student rows
        const students = enrollments.map((e) => {
            const grades = gradeMap[e.studentId] ?? {};
            const published = Object.values(grades).filter(
                (g): g is GradeEntry & { grade: number } =>
                    g != null && g.status === "PUBLISHED" && g.grade != null,
            );
            const average = published.length > 0
                ? published.reduce((s, g) => s + g.grade, 0) / published.length
                : null;
            return { id: e.studentId, name: e.student.name, email: e.student.email, grades, average };
        });

        // per-assessment averages (published only)
        const assessmentAverages: Record<string, number | null> = {};
        for (const a of assessments) {
            const vals = students
                .map((s) => s.grades[a.id])
                .filter((g): g is GradeEntry & { grade: number } =>
                    g != null && g.status === "PUBLISHED" && g.grade != null,
                );
            assessmentAverages[a.id] = vals.length > 0
                ? vals.reduce((s, g) => s + g.grade, 0) / vals.length
                : null;
        }

        // overall published average
        const allPublished = students.flatMap((s) =>
            Object.values(s.grades).filter(
                (g): g is GradeEntry & { grade: number } =>
                    g != null && g.status === "PUBLISHED" && g.grade != null,
            ),
        );
        const overallAverage = allPublished.length > 0
            ? allPublished.reduce((s, g) => s + g.grade, 0) / allPublished.length
            : null;

        return NextResponse.json({
            success: true,
            assessments: assessments.map((a) => ({
                id: a.id,
                title: a.title,
                maxTotalScore: Number(a.maxTotalScore),
            })),
            students,
            assessmentAverages,
            overallAverage,
        });
    } catch (e) {
        console.error(e);
        return NextResponse.json({ success: false, error: "Error al obtener notas" }, { status: 500 });
    }
}
