import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { requireAssessmentAccess, requireStaff } from "@/lib/authz";
import { parseUploadUrl, submissionsFolder, uploadExists } from "@/lib/storage";
import { resetGradingForNewFile } from "@/lib/gradingReset";
import { normalizeStudentName, resolveTypedStudent, type TypedStudent } from "@/lib/studentIdentity";
import { createPlaceholderStudent } from "@/lib/studentPlaceholder";

type BatchRecordInput = {
    studentId?: string;
    // 04-nov-2026: alumno escrito a mano en "Ingresar exámenes" (texto libre).
    // Se busca entre los matriculados por nombre o correo; con createIfMissing,
    // si no hay ninguno, se crea y se matricula en el curso.
    studentName?: string;
    createIfMissing?: boolean;
    apellido?: string;
    nombre?: string;
    fileName: string;
    // 27-sep-2026: el alumno ya tiene una entrega con otro archivo en esta
    // evaluación y el profesor confirmó reemplazarla. Sin esto, el registro se
    // rechaza en vez de pisar la entrega en silencio.
    replaceExisting?: boolean;
};

// `code` permite a la interfaz reconocer el caso "ya tiene entrega" y pedir
// confirmación para reintentar con replaceExisting.
type BatchError = { record: string; error: string; code?: "EXISTING_SUBMISSION"; studentId?: string };

// 10-sep-2026: antes esto era `findOrCreateStudent` y CREABA el alumno cuando
// no encontraba match. Con "Nuevo Escaneo" adivinando el nombre desde el
// nombre del archivo, subir 8 escaneos tipo "CamScanner 09-10-2026.pdf"
// terminaba creando un alumno fantasma ("SinNombre Camscanner") y metiendo
// las 8 entregas encima de él (se pisan entre sí por la clave única
// assessmentId+studentId), reportando "guardado correctamente". Ahora solo
// busca entre los alumnos matriculados en el curso de la evaluación y, si no
// encuentra a nadie, devuelve null para que el registro se reporte como error.
// 04-nov-2026: un alumno nuevo solo se crea por `studentName` +
// `createIfMissing`, es decir, con un nombre que el profesor escribió y
// confirmó en pantalla; nunca a partir de una adivinanza como esta.
async function findEnrolledStudent(
    courseId: string,
    nombre: string,
    apellido: string,
): Promise<string | null> {
    const nombreNorm = normalizeStudentName(nombre);
    const apellidoNorm = normalizeStudentName(apellido);
    if (!nombreNorm && !apellidoNorm) return null;

    const enrollments = await prisma.enrollment.findMany({
        where: { courseId },
        include: { student: { select: { id: true, name: true, email: true } } },
    });

    // Se aceptan las dos formas ("Nombre Apellido" y "Apellido Nombre") porque
    // el origen del dato puede venir en cualquiera de los dos órdenes.
    const candidates = new Set(
        [`${nombreNorm} ${apellidoNorm}`, `${apellidoNorm} ${nombreNorm}`]
            .map((c) => c.trim())
            .filter(Boolean),
    );

    const hit = enrollments.find((e) => candidates.has(normalizeStudentName(e.student.name)));
    return hit?.student.id ?? null;
}

function typedStudentError(typed: Exclude<TypedStudent, { kind: "enrolled" }>): string {
    switch (typed.kind) {
        case "ambiguous":
            return `Hay ${typed.count} alumnos matriculados con ese nombre: escribe el correo del que corresponde.`;
        case "invalid":
            return typed.reason;
        case "new":
            return `${typed.name} no está matriculado en este curso.`;
        case "empty":
            return "Sin alumno asignado.";
    }
}

export async function POST(request: NextRequest) {
    const staff = await requireStaff();
    if (!staff.ok) return staff.response;

    try {
        const body = await request.json();

        const assessmentId = (body?.assessmentId ?? body?.evaluationId ?? "").toString();
        const inputRecords = Array.isArray(body?.records) ? (body.records as BatchRecordInput[]) : [];

        if (!assessmentId || inputRecords.length === 0) {
            return NextResponse.json(
                { success: false, error: "assessmentId y records son requeridos" },
                { status: 400 },
            );
        }

        const auth = await requireAssessmentAccess(assessmentId);
        if (!auth.ok) return auth.response;
        const assessment = auth.assessment;

        let saved = 0;
        // Cada resultado lleva el submissionId creado/actualizado — lo necesita
        // el caller (p. ej. "Ingresar Exámenes") para poder disparar la
        // calificación con IA inmediatamente después de guardar la entrega.
        const results: Array<{ studentId: string; submissionId: string; replaced: boolean; createdStudent: boolean }> = [];
        // Los registros que no se pudieron guardar se devuelven explícitos en
        // vez de descartarse en silencio: sin alumno no puede existir una
        // Submission (clave única assessmentId+studentId).
        const errors: BatchError[] = [];

        for (const record of inputRecords) {
            const label = record.fileName || `${record.nombre ?? ""} ${record.apellido ?? ""}`.trim() || "registro sin nombre";
            // El alumno de la entrega: uno matriculado (studentId) o, desde el
            // 04-nov-2026, uno nuevo que se crea y matricula junto con ella.
            let studentId: string | null = null;
            let newStudentName: string | null = null;

            // 26-sep-2026: el archivo tiene que haberse subido a la carpeta de
            // ESTA evaluación (/api/upload). Antes se aceptaba cualquier ruta
            // del cliente, y studentImage.ts la leía del disco tal cual.
            const upload = parseUploadUrl(record.fileName ?? "");
            // 10-oct-2026: con la subida directa a S3 el servidor no vio el
            // archivo, así que además se verifica que exista en el bucket.
            if (!upload || upload.folder !== submissionsFolder(assessmentId) || !(await uploadExists(record.fileName))) {
                errors.push({ record: label, error: "Archivo inválido: súbelo de nuevo desde esta evaluación." });
                continue;
            }

            if (record.studentId) {
                // 26-sep-2026: el alumno tiene que estar matriculado en el curso
                // de la evaluación (antes bastaba con que existiera el usuario).
                const enrolled = await prisma.enrollment.findUnique({
                    where: { studentId_courseId: { studentId: record.studentId, courseId: assessment.courseId } },
                    select: { id: true },
                });
                if (!enrolled) {
                    errors.push({ record: label, error: "El alumno asignado no está matriculado en este curso" });
                    continue;
                }
                studentId = record.studentId;
            } else if (record.studentName?.trim()) {
                const enrolled = await prisma.enrollment.findMany({
                    where: { courseId: assessment.courseId },
                    select: { student: { select: { id: true, name: true, email: true } } },
                });
                const typed = resolveTypedStudent(record.studentName, enrolled.map((e) => e.student));
                if (typed.kind === "enrolled") {
                    studentId = typed.studentId;
                } else if (typed.kind === "new" && record.createIfMissing) {
                    newStudentName = typed.name;
                } else {
                    errors.push({ record: label, error: typedStudentError(typed) });
                    continue;
                }
            } else {
                const found = await findEnrolledStudent(
                    assessment.courseId,
                    record.nombre ?? "",
                    record.apellido ?? "",
                );
                if (!found) {
                    const intento = `${record.nombre ?? ""} ${record.apellido ?? ""}`.trim();
                    errors.push({
                        record: label,
                        error: intento
                            ? `No hay ningún alumno matriculado en el curso que calce con "${intento}". Asigna el alumno a mano.`
                            : "Sin alumno asignado.",
                    });
                    continue;
                }
                studentId = found;
            }

            // 27-sep-2026: si el alumno ya tiene una entrega con OTRO archivo,
            // no se pisa en silencio: hay que confirmar el reemplazo. Al
            // reemplazar, la corrección anterior ya no corresponde al examen
            // guardado, así que vuelve a PENDING (el historial se conserva).
            const existing = studentId
                ? await prisma.submission.findUnique({
                    where: { assessmentId_studentId: { assessmentId, studentId } },
                    select: { fileUrl: true, grading: { select: { id: true } } },
                })
                : null;
            const isReplacement = !!existing?.fileUrl && existing.fileUrl !== record.fileName;
            if (isReplacement && !record.replaceExisting) {
                errors.push({
                    record: label,
                    error: "Este alumno ya tiene una entrega en esta evaluación. Confirma el reemplazo para subir la nueva.",
                    code: "EXISTING_SUBMISSION",
                    studentId: studentId ?? undefined,
                });
                continue;
            }

            // El alumno nuevo se crea en la misma transacción que su entrega:
            // si algo falla, no queda un alumno sin entrega.
            const stored = await prisma.$transaction(async (tx) => {
                const sid = studentId
                    ?? (newStudentName ? await createPlaceholderStudent(tx, assessment.courseId, newStudentName) : null);
                if (!sid) throw new Error("Registro sin alumno");
                const row = await tx.submission.upsert({
                    where: { assessmentId_studentId: { assessmentId, studentId: sid } },
                    update: {
                        fileUrl: record.fileName,
                        submittedAt: new Date(),
                    },
                    create: {
                        assessmentId,
                        studentId: sid,
                        fileUrl: record.fileName,
                    },
                });
                if (isReplacement && existing?.grading) {
                    await resetGradingForNewFile(tx, existing.grading.id, existing.fileUrl);
                }
                return { row, studentId: sid };
            });
            saved++;
            results.push({
                studentId: stored.studentId,
                submissionId: stored.row.id,
                replaced: isReplacement,
                createdStudent: !studentId,
            });
        }

        // Si no se guardó nada, se responde como fallo para que los callers que
        // solo miran `success` muestren el motivo en vez de un falso "listo".
        if (saved === 0) {
            return NextResponse.json(
                { success: false, error: errors[0]?.error ?? "No se guardó ninguna entrega", saved, results, errors },
                { status: 400 },
            );
        }

        await logActivity({ userId: staff.session.id, action: "submissions.uploaded", assessmentId, details: { count: saved, errors: errors.length } });
        return NextResponse.json({ success: true, saved, results, errors });
    } catch (e) {
        console.error("[records/batch]", e);
        return NextResponse.json({ success: false, error: "Error al guardar submissions" }, { status: 500 });
    }
}
