import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { requireCourseAccess } from "@/lib/authz";
import {
    rutToEmail,
    normalizeRut,
    normalizeEmail,
    isValidEmail,
    formatStudentName,
} from "@/lib/studentIdentity";
import { unusablePassword } from "@/lib/password";
import { findPlaceholderInCourse } from "@/lib/studentPlaceholder";

type StudentInput = { rut?: string; nombre: string; email?: string };

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const { id: courseId } = await context.params;
    const auth = await requireCourseAccess(courseId);
    if (!auth.ok) return auth.response;

    try {
        const { students }: { students: StudentInput[] } = await request.json();

        if (!Array.isArray(students) || students.length === 0) {
            return NextResponse.json({ success: false, error: "Sin alumnos para importar" }, { status: 400 });
        }

        let newUsers = 0;
        let newEnrollments = 0;
        let alreadyEnrolled = 0;
        let completedPlaceholders = 0;
        const errors: Array<{ record: string; error: string }> = [];

        for (const s of students) {
            const name = formatStudentName(s.nombre ?? "");
            const rut = s.rut ? normalizeRut(s.rut) : null;
            const label = name || rut || "fila sin datos";

            // 10-sep-2026: el correo del archivo manda. `rutToEmail` quedó solo
            // como respaldo para archivos antiguos que traen RUT y nombre pero
            // ninguna columna de correo — un correo inventado no sirve para
            // contactar al alumno ni para que entre al portal, así que conviene
            // que los archivos nuevos traigan la columna.
            const emailRaw = s.email?.trim()
                ? normalizeEmail(s.email)
                : (rut ? rutToEmail(rut) : "");

            if (!name || !emailRaw) {
                errors.push({ record: label, error: "Falta el nombre, o el correo y el RUT (se necesita al menos uno de los dos)." });
                continue;
            }
            if (s.email?.trim() && !isValidEmail(emailRaw)) {
                errors.push({ record: label, error: `"${s.email.trim()}" no parece un correo válido.` });
                continue;
            }

            const byEmail = await prisma.user.findUnique({
                where: { email: emailRaw },
                select: { id: true, rut: true },
            });

            let userId: string;
            if (byEmail) {
                // Completa el RUT si la cuenta venía sin él; nunca lo sobrescribe.
                if (rut && !byEmail.rut) {
                    const rutTaken = await prisma.user.findUnique({ where: { rut }, select: { id: true } });
                    if (!rutTaken) {
                        await prisma.user.update({ where: { id: byEmail.id }, data: { rut } });
                    }
                }
                userId = byEmail.id;
            } else {
                if (rut) {
                    const byRut = await prisma.user.findUnique({ where: { rut }, select: { email: true } });
                    if (byRut) {
                        errors.push({
                            record: label,
                            error: `El RUT ${rut} ya está registrado con el correo ${byRut.email}.`,
                        });
                        continue;
                    }
                }
                // 04-nov-2026: un alumno sin correo del curso con este nombre
                // (creado al ingresar exámenes) se completa en vez de duplicarse.
                const placeholder = await findPlaceholderInCourse(courseId, name);
                if (placeholder) {
                    await prisma.user.update({ where: { id: placeholder.id }, data: { email: emailRaw, rut } });
                    completedPlaceholders++;
                    alreadyEnrolled++;
                    continue;
                }
                // 21-sep-2026: contraseña default hasheada, no en texto
                // plano — ver src/lib/password.ts.
                const created = await prisma.user.create({
                    data: { email: emailRaw, name, rut, role: "STUDENT", password: unusablePassword() },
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

        if (newEnrollments + completedPlaceholders > 0) {
            await logActivity({
                userId: auth.session.id,
                action: "course.students_enrolled",
                courseId,
                details: { count: newEnrollments + completedPlaceholders, viaImport: true, errors: errors.length },
            });
        }
        return NextResponse.json({ success: true, newUsers, newEnrollments, alreadyEnrolled, completedPlaceholders, errors });
    } catch (e) {
        console.error(e);
        return NextResponse.json({ success: false, error: "Error al importar alumnos" }, { status: 500 });
    }
}
