import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { courseTiming } from "@/lib/gradingTiming";
import { prisma } from "@/lib/prisma";
import { requireCourseAccess, requireCourseManage, isAdmin } from "@/lib/authz";
import { findStaffUser } from "@/lib/courseStaff";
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
                // 25-nov-2026: profesores con acceso al curso.
                collaborators: {
                    select: { createdAt: true, user: { select: { id: true, name: true, email: true } } },
                    orderBy: { user: { name: "asc" } },
                },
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
        return NextResponse.json({ success: true, course, timing, access: auth.access });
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

        const data: { name: string; code?: string; semester?: string; professorId?: string } = { name };
        if (body?.code) data.code = body.code.toString().trim();
        if (body?.semester) data.semester = body.semester.toString().trim();

        // 25-nov-2026: cambiar el profesor a cargo, solo el ADMIN. El nuevo deja
        // de figurar como profesor con acceso (ya lo tiene como dueño); el
        // anterior pierde el acceso salvo que se lo vuelvan a dar.
        const newProfessorId = typeof body?.professorId === "string" ? body.professorId.trim() : "";
        if (newProfessorId && newProfessorId !== auth.course.professorId) {
            if (!isAdmin(auth.session)) {
                return NextResponse.json({ success: false, error: "Solo un administrador puede cambiar el profesor a cargo." }, { status: 403 });
            }
            const target = await findStaffUser({ userId: newProfessorId });
            if ("error" in target) return NextResponse.json({ success: false, error: target.error }, { status: 400 });
            data.professorId = target.id;
        }

        const course = await prisma.$transaction(async (tx) => {
            if (data.professorId) {
                await tx.courseCollaborator.deleteMany({ where: { courseId: id, userId: data.professorId } });
            }
            return tx.course.update({ where: { id }, data, include: { professor: { select: { id: true, name: true } } } });
        });
        await logActivity({
            userId: auth.session.id,
            action: "course.updated",
            courseId: id,
            details: { name: course.name, ...(data.professorId ? { newProfessorId: data.professorId } : {}) },
        });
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
    const auth = await requireCourseManage(id);
    if (!auth.ok) return auth.response;

    try {
        // 26-sep-2026: se borran también los archivos (pruebas y pautas) de
        // sus evaluaciones; antes quedaban huérfanos en el servidor.
        const assessments = await prisma.assessment.findMany({ where: { courseId: id }, select: { id: true } });
        const deleted = await prisma.course.delete({ where: { id } });
        await logActivity({ userId: auth.session.id, action: "course.deleted", courseId: id, details: { name: deleted.name, assessments: assessments.length } });
        await deleteUploadFolders(assessments.flatMap((a) => [submissionsFolder(a.id), pautaFolder(a.id)]));
        return NextResponse.json({ success: true });
    } catch {
        return NextResponse.json({ success: false, error: "Error al eliminar curso" }, { status: 500 });
    }
}
