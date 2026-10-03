import { NextRequest, NextResponse } from "next/server";
import { courseTiming } from "@/lib/gradingTiming";
import { prisma } from "@/lib/prisma";
import { requireCourseAccess } from "@/lib/authz";
import { deleteUploadFolders, pautaFolder, submissionsFolder } from "@/lib/storage";

export async function GET(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const { id } = await context.params;
    const auth = await requireCourseAccess(id);
    if (!auth.ok) return auth.response;

    try {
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
            },
        });
        if (!course) {
            return NextResponse.json({ success: false, error: "Curso no encontrado" }, { status: 404 });
        }
        // 27-sep-2026: tiempo de corrección con IA por evaluación y del curso completo.
        const timing = await courseTiming(course.assessments.map((a) => a.id));
        return NextResponse.json({ success: true, course, timing });
    } catch {
        return NextResponse.json({ success: false, error: "Error al obtener curso" }, { status: 500 });
    }
}

export async function PUT(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const { id } = await context.params;
    const auth = await requireCourseAccess(id);
    if (!auth.ok) return auth.response;

    try {
        const body = await request.json();
        const name = (body?.name ?? "").toString().trim();

        if (!name) {
            return NextResponse.json({ success: false, error: "Nombre de curso requerido" }, { status: 400 });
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
    const { id } = await context.params;
    const auth = await requireCourseAccess(id);
    if (!auth.ok) return auth.response;

    try {
        // 26-sep-2026: se borran también los archivos (pruebas y pautas) de
        // sus evaluaciones; antes quedaban huérfanos en el servidor.
        const assessments = await prisma.assessment.findMany({ where: { courseId: id }, select: { id: true } });
        await prisma.course.delete({ where: { id } });
        await deleteUploadFolders(assessments.flatMap((a) => [submissionsFolder(a.id), pautaFolder(a.id)]));
        return NextResponse.json({ success: true });
    } catch {
        return NextResponse.json({ success: false, error: "Error al eliminar curso" }, { status: 500 });
    }
}
