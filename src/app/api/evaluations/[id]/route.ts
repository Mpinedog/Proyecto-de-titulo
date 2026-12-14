import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { requireAssessmentAccess } from "@/lib/authz";
import { deleteUploadFolders, pautaFolder, submissionsFolder } from "@/lib/storage";
import { getModel } from "@/lib/models";
import { getRoutingPolicies } from "@/lib/routingPolicies";
import { assessmentTiming } from "@/lib/gradingTiming";
import { sortCriteria } from "@/lib/criteriaOrder";

export async function GET(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const { id } = await context.params;
    const auth = await requireAssessmentAccess(id);
    if (!auth.ok) return auth.response;

    try {
        const assessment = await prisma.assessment.findUnique({
            where: { id },
            include: {
                course: {
                    include: {
                        enrollments: {
                            include: { student: { select: { id: true, name: true, email: true } } },
                            orderBy: { student: { name: "asc" } },
                        },
                    },
                },
                rubricCriteria: true,
                // 27-sep-2026: para que "Ingresar exámenes" avise cuando un
                // alumno ya tiene una entrega (y su estado/nota) antes de
                // reemplazarla.
                submissions: {
                    select: {
                        studentId: true,
                        fileUrl: true,
                        grading: { select: { status: true, finalGrade: true, aiGrade: true } },
                    },
                },
            },
        });
        if (!assessment) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }
        // 27-sep-2026: tiempos de corrección con IA (promedio, total y estimación del próximo lote).
        const timing = await assessmentTiming(id);
        // 04-dic-2026: orden natural (Pregunta 2 antes que 10, Parte I antes que II); lo usan la pestaña Preguntas y el Excel.
        return NextResponse.json({ success: true, evaluation: { ...assessment, rubricCriteria: sortCriteria(assessment.rubricCriteria) }, timing });
    } catch {
        return NextResponse.json({ success: false, error: "Error al obtener evaluación" }, { status: 500 });
    }
}

export async function PUT(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const { id } = await context.params;
    const auth = await requireAssessmentAccess(id);
    if (!auth.ok) return auth.response;

    try {
        const body = await request.json();
        const title = (body?.title ?? body?.name ?? "").toString().trim();

        if (!title) {
            return NextResponse.json({ success: false, error: "Título de evaluación requerido" }, { status: 400 });
        }

        const data: Record<string, unknown> = { title };
        if (body?.description !== undefined) data.description = body.description || null;
        if (body?.maxTotalScore != null) data.maxTotalScore = Number(body.maxTotalScore);
        // 26-sep-2026: la pauta solo se cambia subiéndola (rubric/extract); por
        // acá solo se permite quitarla. Antes aceptaba cualquier ruta del
        // cliente como archivo de pauta.
        if (body?.rubricFileUrl === null) data.rubricFileUrl = null;

        // Config IA. 27-sep-2026: el modelo y la temperatura son opcionales —
        // null = lo que diga la tabla de ruteo para la asignatura.
        if (body?.aiModel !== undefined) {
            const aiModel = body.aiModel ? String(body.aiModel) : null;
            if (aiModel && !getModel(aiModel)) {
                return NextResponse.json({ success: false, error: `Modelo no reconocido: ${aiModel}` }, { status: 400 });
            }
            data.aiModel = aiModel;
        }
        if (body?.aiTemperature !== undefined) {
            const temperature = body.aiTemperature != null ? Number(body.aiTemperature) : null;
            if (temperature != null && !(temperature >= 0 && temperature <= 1)) {
                return NextResponse.json({ success: false, error: "La temperatura debe estar entre 0 y 1" }, { status: 400 });
            }
            data.aiTemperature = temperature;
        }
        if (body?.aiPassingPct !== undefined) data.aiPassingPct = body.aiPassingPct != null ? Number(body.aiPassingPct) : null;
        if (body?.aiSystemPrompt !== undefined) data.aiSystemPrompt = body.aiSystemPrompt || null;
        if (body?.aiExtraContext !== undefined) data.aiExtraContext = body.aiExtraContext || null;

        // 27-sep-2026: asignatura (decide la ruta del Router). Si la fija el
        // profesor, ya no la cambia el Agente de pauta al volver a subir la
        // pauta; null la deja sin asignar (se detecta con la próxima pauta).
        if (body?.subjectCategory !== undefined) {
            const subject = body.subjectCategory ? String(body.subjectCategory) : null;
            if (subject) {
                const policies = await getRoutingPolicies();
                if (!policies.some((p) => p.subject === subject)) {
                    return NextResponse.json({ success: false, error: `Asignatura no reconocida: ${subject}` }, { status: 400 });
                }
            }
            data.subjectCategory = subject;
            data.subjectCategorySource = subject ? "profesor" : null;
            data.subjectCategoryReason = null;
        }

        const updated = await prisma.assessment.update({ where: { id }, data });
        await logActivity({
            userId: auth.session.id,
            action: "assessment.updated",
            courseId: auth.assessment.courseId,
            assessmentId: id,
            details: { title: updated.title, fields: Object.keys(data) },
        });
        return NextResponse.json({ success: true, evaluation: updated });
    } catch {
        return NextResponse.json({ success: false, error: "Error al actualizar evaluación" }, { status: 500 });
    }
}

export async function DELETE(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const { id } = await context.params;
    const auth = await requireAssessmentAccess(id);
    if (!auth.ok) return auth.response;

    try {
        const deleted = await prisma.assessment.delete({ where: { id } });
        await logActivity({ userId: auth.session.id, action: "assessment.deleted", courseId: auth.assessment.courseId, assessmentId: id, details: { title: deleted.title } });
        // 26-sep-2026: también sus archivos; antes quedaban huérfanos.
        await deleteUploadFolders([submissionsFolder(id), pautaFolder(id)]);
        return NextResponse.json({ success: true });
    } catch {
        return NextResponse.json({ success: false, error: "Error al eliminar evaluación" }, { status: 500 });
    }
}
