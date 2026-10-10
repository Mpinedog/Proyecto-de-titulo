import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { loadStudentInput } from "@/lib/studentImage";
import { extractRubricStructureFromPauta } from "@/lib/pautaStructure";
import { parseUploadUrl, pautaFolder, saveUpload, uploadExists } from "@/lib/storage";
import { getRoutingPolicies } from "@/lib/routingPolicies";

// 30-ago-2026: corrección holística — este endpoint solo sube/reemplaza el
// archivo de la pauta y lo deja como `rubricFileUrl` de la evaluación — la
// IA la lee directo (adjunta como imagen o PDF) al momento de corregir, no
// se pre-procesa en una lista de criterios para decidir CÓMO calificar. Se
// mantiene el mismo path/nombre de endpoint para no romper a los callers
// existentes (pestaña "Rúbrica" y consola de auditoría).
//
// 09-sep-2026: se vuelve a generar una lista de criterios (RubricCriteria),
// pero con un propósito distinto al de antes del 30-ago: ya no se usa para
// decidir cómo corregir (eso lo sigue haciendo la IA leyendo la pauta
// completa en cada corrección, ver grader.ts), sino para fijar los
// "códigos de pregunta + puntaje máximo" que grader.ts le pide de vuelta a
// la IA como desglose por pregunta (ver GradingContext.criteria), y así
// poder armar la tabla de resultados por alumno/pregunta (excelExport.ts y
// la tabla de la pestaña "Resultados" ya sabían leer esto, solo estaban sin
// datos desde el cambio a corrección holística). Si la extracción falla (la
// IA no encuentra preguntas con puntaje, o la pauta es ambigua), NO se
// bloquea la subida — la pauta ya quedó guardada y sirve igual para
// calificar, solo no habrá desglose por pregunta hasta que el profesor
// defina los criterios a mano en la pestaña "Rúbrica" (mismo PUT /rubric de
// siempre). El profesor puede editar/corregir lo que la IA propuso ahí
// mismo antes de usarlo.

// 10-oct-2026: tope de la función en Vercel (Hobby permite hasta 300 s); el
// Agente de pauta lee el PDF completo de la pauta.
export const maxDuration = 300;

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
    }

    try {
        const { id } = await context.params;

        const assessment = await prisma.assessment.findUnique({
            where: { id },
            include: { course: { select: { professorId: true, name: true } } },
        });
        if (!assessment) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }
        if (session.role !== "ADMIN" && session.id !== assessment.course.professorId) {
            return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
        }

        // 10-oct-2026: dos formas de recibir la pauta. JSON { fileUrl } cuando
        // el navegador ya la subió directo al bucket (/api/upload/presign, para
        // no chocar con el límite de 4,5 MB de Vercel), o formData con el
        // archivo cuando el almacenamiento es local.
        let rubricFileUrl: string;
        if (request.headers.get("content-type")?.includes("application/json")) {
            const body = await request.json().catch(() => null) as { fileUrl?: unknown } | null;
            const fileUrl = String(body?.fileUrl ?? "");
            const parsed = parseUploadUrl(fileUrl);
            if (!parsed || parsed.folder !== pautaFolder(id) || !(await uploadExists(fileUrl))) {
                return NextResponse.json({ success: false, error: "No se encontró la pauta subida. Vuelve a subirla." }, { status: 400 });
            }
            rubricFileUrl = fileUrl;
        } else {
            const formData = await request.formData();
            const file = formData.get("file") as File | null;
            if (!file || file.size === 0) {
                return NextResponse.json({ success: false, error: "Archivo vacío o ausente" }, { status: 400 });
            }
            // 26-sep-2026: almacenamiento privado (src/lib/storage.ts), con nombre
            // único para no sobrescribir una pauta anterior que el historial
            // (GradingVersion.pautaFileUrlUsed) todavía referencia.
            rubricFileUrl = await saveUpload(pautaFolder(id), file.name, Buffer.from(await file.arrayBuffer()));
        }

        await prisma.assessment.update({ where: { id }, data: { rubricFileUrl } });

        // Extracción de la estructura de preguntas — best-effort, no bloquea
        // la subida de la pauta si falla.
        let structureWarning: string | null = null;
        try {
            const pautaInput = await loadStudentInput(rubricFileUrl);
            const policies = await getRoutingPolicies();
            const structure = await extractRubricStructureFromPauta(
                pautaInput,
                id,
                policies.map((p) => ({ subject: p.subject, label: p.label })),
                { title: assessment.title, courseName: assessment.course.name, description: assessment.description },
            );
            const extracted = structure.criteria;
            // 27-sep-2026: asignatura propuesta por el Agente de pauta. No pisa
            // una que el profesor haya fijado a mano.
            if (structure.subject && assessment.subjectCategorySource !== "profesor") {
                await prisma.assessment.update({
                    where: { id },
                    data: {
                        subjectCategory: structure.subject,
                        subjectCategorySource: "ia",
                        subjectCategoryReason: structure.subjectReason,
                    },
                });
            }
            // El puntaje máximo de la evaluación se deriva de la pauta: suma de
            // los puntajes de cada pregunta extraída. Ya no se pide a mano al
            // crear la evaluación (ver dashboard/.../evaluaciones/nueva).
            const maxTotalScore = extracted.reduce((sum, c) => sum + Number(c.maxScore), 0);
            await prisma.$transaction([
                prisma.rubricCriteria.deleteMany({ where: { assessmentId: id } }),
                prisma.rubricCriteria.createMany({
                    data: extracted.map((c) => ({
                        assessmentId: id,
                        name: c.name,
                        maxScore: c.maxScore,
                        description: c.description,
                        referenceAnswer: c.referenceAnswer,
                    })),
                }),
                prisma.assessment.update({ where: { id }, data: { maxTotalScore } }),
            ]);
        } catch (e) {
            structureWarning = e instanceof Error
                ? `La pauta se subió correctamente, pero no se pudo generar el desglose de preguntas automáticamente: ${e.message}. Puedes definirlas a mano en esta misma pestaña.`
                : "La pauta se subió correctamente, pero no se pudo generar el desglose de preguntas automáticamente. Puedes definirlas a mano en esta misma pestaña.";
        }

        const updated = await prisma.assessment.findUnique({
            where: { id },
            include: { rubricCriteria: { orderBy: { name: "asc" } } },
        });

        return NextResponse.json({
            success: true,
            rubricFileUrl,
            evaluation: updated,
            structureWarning,
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : "Error al subir la pauta";
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
