import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { normalizeRut, normalizeEmail, isValidEmail, formatStudentName } from "@/lib/studentIdentity";
import { hashPassword } from "@/lib/password";
import { isDevStage } from "@/lib/stage";

// 10-sep-2026: los `catch {}` de estas rutas devolvían un mensaje genérico y se
// tragaban la causa real (p.ej. "Unknown argument `rut`" cuando falta correr
// `prisma db push` tras agregar la columna). Ahora siempre se loguea en el
// servidor y, en STAGE=dev, el detalle viaja al cliente para no tener que ir a
// buscarlo a la consola.
function errorResponse(context: string, e: unknown, status = 500) {
    console.error(`[${context}]`, e);
    const detail = e instanceof Error ? e.message : String(e);
    return NextResponse.json(
        {
            success: false,
            error: isDevStage() ? `${context}: ${detail}` : context,
        },
        { status },
    );
}

// 10-sep-2026: matrícula manual de un alumno. Hasta ahora la única forma de
// inscribir a alguien era el import CSV/XLSX o tocar la base a mano, así que
// un curso recién creado quedaba sin alumnos y no se podía ingresar ninguna
// entrega (ver el selector obligatorio de alumno en "Ingresar Exámenes" y
// "Nuevo Escaneo").
//
// El correo es el REAL del alumno y es obligatorio — antes se inventaba uno a
// partir del RUT (`<rut>@alumnos.examai.cl`), que no sirve para contactarlo ni
// para que entre al portal. El RUT es opcional y se guarda en `User.rut`.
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
        const body = await request.json();
        const nombre = (body?.nombre ?? body?.name ?? "").toString().trim();
        const emailRaw = (body?.email ?? "").toString().trim();
        const rutRaw = (body?.rut ?? "").toString().trim();

        if (!nombre || !emailRaw) {
            return NextResponse.json(
                { success: false, error: "Nombre y correo son requeridos" },
                { status: 400 },
            );
        }
        if (!isValidEmail(emailRaw)) {
            return NextResponse.json(
                { success: false, error: `"${emailRaw}" no parece un correo válido.` },
                { status: 400 },
            );
        }

        const course = await prisma.course.findUnique({ where: { id: courseId } });
        if (!course) {
            return NextResponse.json({ success: false, error: "Curso no encontrado" }, { status: 404 });
        }

        const email = normalizeEmail(emailRaw);
        const name = formatStudentName(nombre);
        const rut = rutRaw ? normalizeRut(rutRaw) : null;

        const byEmail = await prisma.user.findUnique({
            where: { email },
            select: { id: true, name: true, rut: true },
        });

        let studentId: string;
        let createdUser = false;

        if (byEmail) {
            // El correo manda: si además viene un RUT, se completa (cuenta vieja
            // sin RUT) o se avisa del choque en vez de sobrescribir en silencio.
            if (rut && byEmail.rut && byEmail.rut !== rut) {
                return NextResponse.json(
                    {
                        success: false,
                        error: `${email} ya está registrado con el RUT ${byEmail.rut}. Corrige el RUT o usa otro correo.`,
                    },
                    { status: 409 },
                );
            }
            if (rut && !byEmail.rut) {
                const rutTaken = await prisma.user.findUnique({ where: { rut }, select: { email: true } });
                if (rutTaken) {
                    return NextResponse.json(
                        {
                            success: false,
                            error: `El RUT ${rut} ya está asignado a ${rutTaken.email}.`,
                        },
                        { status: 409 },
                    );
                }
                await prisma.user.update({ where: { id: byEmail.id }, data: { rut } });
            }
            studentId = byEmail.id;
        } else {
            if (rut) {
                const byRut = await prisma.user.findUnique({ where: { rut }, select: { email: true } });
                if (byRut) {
                    return NextResponse.json(
                        {
                            success: false,
                            error: `El RUT ${rut} ya está registrado con el correo ${byRut.email}. Usa ese correo o corrige el RUT.`,
                        },
                        { status: 409 },
                    );
                }
            }
            // 21-sep-2026: contraseña default hasheada, no en texto plano
            // — ver src/lib/password.ts.
            const created = await prisma.user.create({
                data: { email, name, rut, role: "STUDENT", password: hashPassword("demo1234") },
                select: { id: true },
            });
            studentId = created.id;
            createdUser = true;
        }

        const existingEnrollment = await prisma.enrollment.findUnique({
            where: { studentId_courseId: { studentId, courseId } },
        });
        if (existingEnrollment) {
            return NextResponse.json(
                { success: false, error: `${byEmail?.name ?? name} ya está inscrito en este curso.` },
                { status: 409 },
            );
        }

        const enrollment = await prisma.enrollment.create({
            data: { studentId, courseId },
            include: { student: { select: { id: true, name: true, email: true } } },
        });

        return NextResponse.json({ success: true, enrollment, createdUser }, { status: 201 });
    } catch (e) {
        return errorResponse("Error al inscribir al alumno", e);
    }
}

// Sin `enrollmentId` borra todas las inscripciones del curso (botón "Limpiar
// lista"); con `?enrollmentId=...` borra solo esa, para poder deshacer una
// matrícula mal escrita sin vaciar el curso entero.
export async function DELETE(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    try {
        const { id: courseId } = await context.params;

        const course = await prisma.course.findUnique({ where: { id: courseId } });
        if (!course) {
            return NextResponse.json({ success: false, error: "Curso no encontrado" }, { status: 404 });
        }

        const enrollmentId = request.nextUrl.searchParams.get("enrollmentId");

        if (enrollmentId) {
            // El `courseId` en el where evita borrar una inscripción de otro curso.
            const enrollment = await prisma.enrollment.findFirst({
                where: { id: enrollmentId, courseId },
                include: { student: { select: { id: true, name: true } } },
            });
            if (!enrollment) {
                return NextResponse.json(
                    { success: false, error: "Inscripción no encontrada en este curso" },
                    { status: 404 },
                );
            }

            // Las Submission cuelgan de studentId, no de la inscripción: si se
            // borra la matrícula de alguien que ya entregó, sus entregas quedan
            // en la base pero desaparecen de la lista del curso. Se bloquea en
            // vez de dejar datos huérfanos en silencio.
            const submissionCount = await prisma.submission.count({
                where: { studentId: enrollment.studentId, assessment: { courseId } },
            });
            if (submissionCount > 0) {
                return NextResponse.json(
                    {
                        success: false,
                        error: `${enrollment.student.name} tiene ${submissionCount} entrega${submissionCount !== 1 ? "s" : ""} en este curso. Elimina esas entregas antes de sacarlo de la lista.`,
                    },
                    { status: 409 },
                );
            }

            await prisma.enrollment.delete({ where: { id: enrollment.id } });
            return NextResponse.json({ success: true, deleted: 1 });
        }

        const { count } = await prisma.enrollment.deleteMany({ where: { courseId } });
        return NextResponse.json({ success: true, deleted: count });
    } catch (e) {
        return errorResponse("Error al eliminar inscripciones", e);
    }
}
