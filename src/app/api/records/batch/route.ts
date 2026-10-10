import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAssessmentAccess, requireStaff } from "@/lib/authz";
import { parseUploadUrl, submissionsFolder, uploadExists } from "@/lib/storage";
import { resetGradingForNewFile } from "@/lib/gradingReset";

type BatchRecordInput = {
    studentId?: string;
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

// Normalización canónica para comparar nombres: sin tildes, minúsculas, solo
// letras/dígitos separados por un espacio. Espeja la que usa el matcher de
// "Ingresar Exámenes" para que un nombre calce igual en ambos caminos.
function norm(value: string): string {
    return value
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

// 10-sep-2026: antes esto era `findOrCreateStudent` y CREABA el alumno cuando
// no encontraba match. Con "Nuevo Escaneo" adivinando el nombre desde el
// nombre del archivo, subir 8 escaneos tipo "CamScanner 09-10-2026.pdf"
// terminaba creando un alumno fantasma ("SinNombre Camscanner") y metiendo
// las 8 entregas encima de él (se pisan entre sí por la clave única
// assessmentId+studentId), reportando "guardado correctamente". Ahora solo
// busca entre los alumnos matriculados en el curso de la evaluación y, si no
// encuentra a nadie, devuelve null para que el registro se reporte como error.
async function findEnrolledStudent(
    courseId: string,
    nombre: string,
    apellido: string,
): Promise<string | null> {
    const nombreNorm = norm(nombre);
    const apellidoNorm = norm(apellido);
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

    const hit = enrollments.find((e) => candidates.has(norm(e.student.name)));
    return hit?.student.id ?? null;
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
        const results: Array<{ studentId: string; submissionId: string; replaced: boolean }> = [];
        // Los registros que no se pudieron guardar se devuelven explícitos en
        // vez de descartarse en silencio: sin alumno no puede existir una
        // Submission (clave única assessmentId+studentId).
        const errors: BatchError[] = [];

        for (const record of inputRecords) {
            const label = record.fileName || `${record.nombre ?? ""} ${record.apellido ?? ""}`.trim() || "registro sin nombre";
            let studentId: string;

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
            const existing = await prisma.submission.findUnique({
                where: { assessmentId_studentId: { assessmentId, studentId } },
                select: { fileUrl: true, grading: { select: { id: true } } },
            });
            const isReplacement = !!existing?.fileUrl && existing.fileUrl !== record.fileName;
            if (isReplacement && !record.replaceExisting) {
                errors.push({
                    record: label,
                    error: "Este alumno ya tiene una entrega en esta evaluación. Confirma el reemplazo para subir la nueva.",
                    code: "EXISTING_SUBMISSION",
                    studentId,
                });
                continue;
            }

            const submission = await prisma.$transaction(async (tx) => {
                const row = await tx.submission.upsert({
                    where: { assessmentId_studentId: { assessmentId, studentId } },
                    update: {
                        fileUrl: record.fileName,
                        submittedAt: new Date(),
                    },
                    create: {
                        assessmentId,
                        studentId,
                        fileUrl: record.fileName,
                    },
                });
                if (isReplacement && existing?.grading) {
                    await resetGradingForNewFile(tx, existing.grading.id, existing.fileUrl);
                }
                return row;
            });
            saved++;
            results.push({ studentId, submissionId: submission.id, replaced: isReplacement });
        }

        // Si no se guardó nada, se responde como fallo para que los callers que
        // solo miran `success` muestren el motivo en vez de un falso "listo".
        if (saved === 0) {
            return NextResponse.json(
                { success: false, error: errors[0]?.error ?? "No se guardó ninguna entrega", saved, results, errors },
                { status: 400 },
            );
        }

        return NextResponse.json({ success: true, saved, results, errors });
    } catch (e) {
        console.error("[records/batch]", e);
        return NextResponse.json({ success: false, error: "Error al guardar submissions" }, { status: 500 });
    }
}
