import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { requireStaff, ownCoursesWhere, isAdmin, courseAccess } from "@/lib/authz";
import { findStaffUser } from "@/lib/courseStaff";

export async function GET() {
    const auth = await requireStaff();
    if (!auth.ok) return auth.response;

    try {
        // 26-sep-2026: un profesor solo ve sus cursos; el ADMIN, todos.
        const courses = await prisma.course.findMany({
            where: ownCoursesWhere(auth.session),
            include: {
                professor: { select: { id: true, name: true } },
                collaborators: { select: { userId: true } },
                _count: {
                    select: {
                        assessments: true,
                        enrollments: true,
                    },
                },
            },
            orderBy: { name: "asc" },
        });
        // 25-nov-2026: access dice si la sesión está a cargo del curso o tiene acceso.
        const session = auth.session;
        return NextResponse.json({
            success: true,
            courses: courses.map(({ collaborators, ...c }) => ({
                ...c,
                collaboratorCount: collaborators.length,
                access: courseAccess(session, { professorId: c.professorId, collaboratorIds: collaborators.map((x) => x.userId) }),
            })),
        });
    } catch {
        return NextResponse.json({ success: false, error: "Error al listar cursos" }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    const auth = await requireStaff();
    if (!auth.ok) return auth.response;
    const session = auth.session;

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
        // 26-sep-2026: solo el ADMIN puede crear un curso a nombre de otro.
        if (professorId !== session.id && !isAdmin(session)) {
            return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
        }
        // 25-nov-2026: el profesor a cargo tiene que ser una cuenta de profesor o ADMIN.
        if (professorId !== session.id) {
            const target = await findStaffUser({ userId: professorId });
            if ("error" in target) return NextResponse.json({ success: false, error: target.error }, { status: 400 });
        }

        const course = await prisma.course.create({
            data: { name, code, semester, professorId },
            include: { professor: { select: { id: true, name: true } } },
        });

        await logActivity({ userId: session.id, action: "course.created", courseId: course.id, details: { name: course.name, semester: course.semester } });
        return NextResponse.json({ success: true, course }, { status: 201 });
    } catch {
        return NextResponse.json({ success: false, error: "Error al crear curso" }, { status: 500 });
    }
}
