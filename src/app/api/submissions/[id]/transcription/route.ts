import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { requireSubmissionAccess } from "@/lib/authz";
import { checkCorrectionLimit } from "@/lib/correctionLimit";
import { storeTranscription } from "@/lib/gradingService";
import { modelLabel } from "@/lib/models";
import { describeProviderError } from "@/lib/pautaStructure";
import { routeAssessment } from "@/lib/router";
import { getRoutingPolicies } from "@/lib/routingPolicies";
import { loadStudentInput } from "@/lib/studentImage";
import { redactPersonalData, transcribeExam } from "@/lib/transcriber";

// 18-oct-2026: transcripción de la entrega (Agente de Ingesta) para la consola
// de revisión. Human-in-the-Loop en la lectura: el profesor ve la transcripción
// junto al PDF y, antes de calificar, puede volver a transcribir o corregirla.
// La medición del 18-oct mostró que una sola transcripción falla en algunos
// números que deciden el puntaje sin marcarlos como dudosos
// (Memoria/Datos validacion 2026-10/VARIACION_TRANSCRIPCION.md).
//
//   GET  → la transcripción guardada y si la asignatura corrige en dos pasos
//   POST → transcribe de nuevo (reemplaza la guardada, también si fue editada)
//   PUT  → guarda la transcripción corregida por el profesor ({ text })

export const maxDuration = 120;

const MAX_TEXT_CHARS = 100_000;

async function loadState(submissionId: string) {
    const submission = await prisma.submission.findUnique({
        where: { id: submissionId },
        select: {
            fileUrl: true,
            transcription: true,
            transcriptionFileUrl: true,
            transcriptionModel: true,
            transcribedAt: true,
            transcriptionEditedAt: true,
            transcriptionEditedById: true,
            assessment: {
                select: {
                    subjectCategory: true,
                    subjectCategorySource: true,
                    aiModel: true,
                    aiTemperature: true,
                    course: { select: { professorId: true } },
                },
            },
            grading: {
                select: { versions: { orderBy: { versionNumber: "desc" }, take: 1, select: { transcriptionUsed: true } } },
            },
        },
    });
    if (!submission) return null;

    const decision = routeAssessment(
        {
            subjectCategory: submission.assessment.subjectCategory,
            subjectCategorySource: submission.assessment.subjectCategorySource,
            modelOverride: submission.assessment.aiModel,
            temperatureOverride: submission.assessment.aiTemperature,
        },
        await getRoutingPolicies(),
    );
    const editedBy = submission.transcriptionEditedById
        ? await prisma.user.findUnique({ where: { id: submission.transcriptionEditedById }, select: { name: true } })
        : null;
    // Una transcripción de otro archivo (se reemplazó la entrega) ya no sirve.
    const current = !!submission.transcription && submission.transcriptionFileUrl === submission.fileUrl;
    const latestUsed = submission.grading?.versions[0]?.transcriptionUsed ?? null;

    return {
        submission,
        body: {
            success: true,
            twoStep: decision.twoStep,
            subjectLabel: decision.subjectLabel,
            hasFile: !!submission.fileUrl,
            transcription: current
                ? {
                      text: submission.transcription!,
                      model: submission.transcriptionModel,
                      modelLabel: submission.transcriptionModel ? modelLabel(submission.transcriptionModel) : null,
                      transcribedAt: submission.transcribedAt,
                      editedAt: submission.transcriptionEditedAt,
                      editedBy: editedBy?.name ?? null,
                      // ¿La corrección vigente se hizo sobre este mismo texto?
                      usedInLatestGrading: latestUsed === submission.transcription,
                  }
                : null,
        },
    };
}

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const { id } = await context.params;
    const auth = await requireSubmissionAccess(id);
    if (!auth.ok) return auth.response;
    try {
        const state = await loadState(id);
        if (!state) return NextResponse.json({ success: false, error: "Entrega no encontrada" }, { status: 404 });
        return NextResponse.json(state.body);
    } catch {
        return NextResponse.json({ success: false, error: "Error al obtener la transcripción" }, { status: 500 });
    }
}

export async function POST(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const { id } = await context.params;
    const auth = await requireSubmissionAccess(id);
    if (!auth.ok) return auth.response;

    const state = await loadState(id);
    if (!state) return NextResponse.json({ success: false, error: "Entrega no encontrada" }, { status: 404 });
    const { submission } = state;
    if (!submission.fileUrl) {
        return NextResponse.json({ success: false, error: "Esta entrega no tiene un archivo para transcribir." }, { status: 400 });
    }

    // Transcribir gasta IA igual que corregir: mismo límite que /grade.
    const limit = await checkCorrectionLimit(submission.assessment.course.professorId);
    if (auth.session.role !== "ADMIN" && !limit.allowed) {
        return NextResponse.json(
            { success: false, error: `Límite de correcciones IA alcanzado (${limit.used}/${limit.limit}). Contacta al administrador para ampliar el límite.` },
            { status: 429 },
        );
    }

    let input;
    try {
        input = await loadStudentInput(submission.fileUrl);
    } catch (e) {
        return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "No se pudo leer el archivo de la entrega" }, { status: 400 });
    }
    try {
        const transcription = await transcribeExam(input, { assessmentId: auth.submission.assessmentId, submissionId: id });
        await storeTranscription(id, submission.fileUrl, transcription);
        await logActivity({ userId: auth.session.id, action: "transcription.redone", assessmentId: auth.submission.assessmentId, submissionId: id });
    } catch (e) {
        return NextResponse.json({ success: false, error: `No se pudo transcribir el examen: ${describeProviderError(e)}.` }, { status: 502 });
    }
    const updated = await loadState(id);
    return NextResponse.json(updated!.body);
}

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const { id } = await context.params;
    const auth = await requireSubmissionAccess(id);
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => null) as { text?: unknown } | null;
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text) return NextResponse.json({ success: false, error: "La transcripción no puede quedar vacía." }, { status: 400 });
    if (text.length > MAX_TEXT_CHARS) {
        return NextResponse.json({ success: false, error: `La transcripción no puede pasar de ${MAX_TEXT_CHARS} caracteres.` }, { status: 400 });
    }

    const state = await loadState(id);
    if (!state) return NextResponse.json({ success: false, error: "Entrega no encontrada" }, { status: 404 });
    if (!state.submission.fileUrl) {
        return NextResponse.json({ success: false, error: "Esta entrega no tiene archivo." }, { status: 400 });
    }

    await prisma.submission.update({
        where: { id },
        data: {
            // Mismo filtro que lo que transcribe la IA: sin RUT ni líneas de nombre.
            transcription: redactPersonalData(text),
            transcriptionFileUrl: state.submission.fileUrl,
            transcriptionEditedAt: new Date(),
            transcriptionEditedById: auth.session.id,
        },
    });
    await logActivity({ userId: auth.session.id, action: "transcription.edited", assessmentId: auth.submission.assessmentId, submissionId: id, details: { chars: text.length } });
    const updated = await loadState(id);
    return NextResponse.json(updated!.body);
}
