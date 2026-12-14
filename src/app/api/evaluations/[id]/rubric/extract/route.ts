import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { courseAccess } from "@/lib/authz";
import { loadStudentInput } from "@/lib/studentImage";
import { unsupportedFormatMessage } from "@/lib/uploadFormats";
import { extractRubricStructureFromPauta } from "@/lib/pautaStructure";
import { parseUploadUrl, pautaFolder, saveUpload, uploadExists } from "@/lib/storage";
import { getRoutingPolicies } from "@/lib/routingPolicies";
import { rubricMaxTotal } from "@/lib/grading";
import { sortCriteria } from "@/lib/criteriaOrder";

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
// bloquea la subida — la pauta ya quedó guardada. El profesor puede
// editar/corregir lo que la IA propuso en la pestaña "Rúbrica" (mismo PUT
// /rubric de siempre).
//
// 11-oct-2026: sin preguntas la evaluación ya no se puede corregir
// (gradingService.ts): la nota es la suma por pregunta y el puntaje máximo
// sale de esa lista, así que corregir sin ella daba notas sobre un máximo
// equivocado (100). Antes la extracción podía fallar casi en silencio (un
// aviso que se perdía al recargar). Ahora la respuesta trae `structureWarning`
// con el motivo, la pantalla de la evaluación avisa mientras falten las
// preguntas y deja volver a leer la pauta sin subirla otra vez (este mismo
// endpoint con { fileUrl } de la pauta ya guardada). El Agente de pauta además
// prueba con un modelo de otro proveedor si el primero falla; en ese caso la
// respuesta trae `structureNotice`.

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
            include: { course: { select: { professorId: true, name: true, collaborators: { select: { userId: true } } } } },
        });
        if (!assessment) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }
        // 25-nov-2026: también los profesores con acceso al curso.
        const { professorId, collaborators } = assessment.course;
        if (!courseAccess(session, { professorId, collaboratorIds: collaborators.map((c) => c.userId) })) {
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
            const unsupported = unsupportedFormatMessage(fileUrl);
            if (unsupported) return NextResponse.json({ success: false, error: unsupported }, { status: 415 });
            rubricFileUrl = fileUrl;
        } else {
            const formData = await request.formData();
            const file = formData.get("file") as File | null;
            if (!file || file.size === 0) {
                return NextResponse.json({ success: false, error: "Archivo vacío o ausente" }, { status: 400 });
            }
            // 04-dic-2026: una pauta en Word quedaba subida sin preguntas (el Agente de pauta no la lee).
            const unsupported = unsupportedFormatMessage(file.name);
            if (unsupported) return NextResponse.json({ success: false, error: unsupported }, { status: 415 });
            // 26-sep-2026: almacenamiento privado (src/lib/storage.ts), con nombre
            // único para no sobrescribir una pauta anterior que el historial
            // (GradingVersion.pautaFileUrlUsed) todavía referencia.
            rubricFileUrl = await saveUpload(pautaFolder(id), file.name, Buffer.from(await file.arrayBuffer()));
        }

        await prisma.assessment.update({ where: { id }, data: { rubricFileUrl } });

        // Extracción de la estructura de preguntas — best-effort, no bloquea
        // la subida de la pauta si falla.
        let structureWarning: string | null = null;
        let structureNotice: string | null = null;
        let pautaModel: string | null = null;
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
            pautaModel = structure.modelUsed;
            structureNotice = structure.fallbackNote;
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
            const maxTotalScore = rubricMaxTotal(extracted);
            await prisma.$transaction([
                prisma.rubricCriteria.deleteMany({ where: { assessmentId: id } }),
                prisma.rubricCriteria.createMany({
                    data: extracted.map((c) => ({
                        assessmentId: id,
                        name: c.name,
                        maxScore: c.maxScore,
                        description: c.description,
                        referenceAnswer: c.referenceAnswer,
                        isBonus: c.isBonus,
                    })),
                }),
                prisma.assessment.update({ where: { id }, data: { maxTotalScore } }),
            ]);
        } catch (e) {
            console.error("[rubric/extract] el Agente de pauta falló", e);
            const reason = e instanceof Error ? e.message.replace(/[.\s]+$/, "") : "error desconocido";
            structureWarning = `La pauta quedó guardada, pero no se pudieron leer sus preguntas: ${reason}. Mientras no haya preguntas con puntaje no se puede corregir: vuelve a leer la pauta con IA o define las preguntas a mano en esta pestaña.`;
        }

        const updated = await prisma.assessment.findUnique({
            where: { id },
            include: { rubricCriteria: true },
        });

        await logActivity({
            userId: session.id,
            action: "assessment.pauta_read",
            courseId: updated?.courseId ?? null,
            assessmentId: id,
            details: { questions: updated?.rubricCriteria.length ?? 0, model: pautaModel ?? null, warning: structureWarning ?? null },
        });
        return NextResponse.json({
            success: true,
            rubricFileUrl,
            evaluation: updated && { ...updated, rubricCriteria: sortCriteria(updated.rubricCriteria) },
            structureWarning,
            structureNotice,
            pautaModel,
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : "Error al subir la pauta";
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
