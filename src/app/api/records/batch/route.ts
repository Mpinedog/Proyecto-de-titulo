import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

type BatchRecordInput = {
    studentId?: string;
    apellido?: string;
    nombre?: string;
    fileName: string;
    textoExtraido: string;
};

type BatchError = { record: string; error: string };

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
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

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

        const assessment = await prisma.assessment.findUnique({ where: { id: assessmentId } });
        if (!assessment) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }

        let saved = 0;
        // Cada resultado lleva el submissionId creado/actualizado — lo necesita
        // el caller (p. ej. "Ingresar Exámenes") para poder disparar la
        // calificación con IA inmediatamente después de guardar la entrega.
        const results: Array<{ studentId: string; submissionId: string }> = [];
        // Los registros que no se pudieron guardar se devuelven explícitos en
        // vez de descartarse en silencio: sin alumno no puede existir una
        // Submission (clave única assessmentId+studentId).
        const errors: BatchError[] = [];

        for (const record of inputRecords) {
            const label = record.fileName || `${record.nombre ?? ""} ${record.apellido ?? ""}`.trim() || "registro sin nombre";
            let studentId: string;

            if (record.studentId) {
                const student = await prisma.user.findUnique({ where: { id: record.studentId } });
                if (!student) {
                    errors.push({ record: label, error: "El alumno asignado ya no existe" });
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

            const submission = await prisma.submission.upsert({
                where: { assessmentId_studentId: { assessmentId, studentId } },
                update: {
                    fileUrl: record.fileName,
                    ocrTranscript: record.textoExtraido,
                    submittedAt: new Date(),
                },
                create: {
                    assessmentId,
                    studentId,
                    fileUrl: record.fileName,
                    ocrTranscript: record.textoExtraido,
                },
            });
            saved++;
            results.push({ studentId, submissionId: submission.id });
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
    } catch {
        return NextResponse.json({ success: false, error: "Error al guardar submissions" }, { status: 500 });
    }
}
