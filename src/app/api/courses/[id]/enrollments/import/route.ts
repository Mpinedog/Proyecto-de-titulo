import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

type StudentInput = { rut: string; nombre: string };

function rutToEmail(rut: string): string {
    return `${rut.replace(/\./g, "").toLowerCase()}@alumnos.examai.cl`;
}

function formatName(raw: string): string {
    return raw
        .replace(/[/\\]/g, " ")         // slash/backslash → space
        .replace(/\s+/g, " ")           // collapse multiple spaces
        .trim()
        .toLowerCase()
        .replace(/(?:^|\s)\S/g, (c) => c.toUpperCase()); // title-case (handles ñ, á, etc.)
}

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    try {
        const { id: courseId } = await context.params;
        const { students }: { students: StudentInput[] } = await request.json();

        if (!Array.isArray(students) || students.length === 0) {
            return NextResponse.json({ success: false, error: "Sin alumnos para importar" }, { status: 400 });
        }

        const course = await prisma.course.findUnique({ where: { id: courseId } });
        if (!course) {
            return NextResponse.json({ success: false, error: "Curso no encontrado" }, { status: 404 });
        }

        let newUsers = 0;
        let newEnrollments = 0;
        let alreadyEnrolled = 0;

        for (const s of students) {
            const email = rutToEmail(s.rut);
            const name = formatName(s.nombre);

            const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true } });
            let userId: string;
            if (existingUser) {
                userId = existingUser.id;
            } else {
                const created = await prisma.user.create({
                    data: { email, name, role: "STUDENT", password: "demo1234" },
                    select: { id: true },
                });
                userId = created.id;
                newUsers++;
            }

            const existingEnrollment = await prisma.enrollment.findUnique({
                where: { studentId_courseId: { studentId: userId, courseId } },
            });

            if (existingEnrollment) {
                alreadyEnrolled++;
            } else {
                await prisma.enrollment.create({ data: { studentId: userId, courseId } });
                newEnrollments++;
            }
        }

        return NextResponse.json({ success: true, newUsers, newEnrollments, alreadyEnrolled });
    } catch (e) {
        console.error(e);
        return NextResponse.json({ success: false, error: "Error al importar alumnos" }, { status: 500 });
    }
}
