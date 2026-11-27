import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { DEFAULT_PASSING_PCT } from "@/lib/grading";
import { checkCorrectionLimit } from "@/lib/correctionLimit";
import { requireAssessmentAccess } from "@/lib/authz";
import { GradingError, prepareGrading, runGrading, saveGrading } from "@/lib/gradingService";
import { modelLabel } from "@/lib/models";
import { classifyProviderError } from "@/lib/llmRetry";
import { describeProviderError } from "@/lib/pautaStructure";

// Corrige una entrega con IA: Agente Router (ruta según la asignatura) →
// Agente Grader → se guarda la corrección para que el profesor la audite.
// 27-sep-2026: la lógica vive en src/lib/gradingService.ts; esta ruta solo
// verifica permisos y el límite de correcciones del profesor.

// 10-oct-2026: tope de la función en Vercel (Hobby permite hasta 300 s). Una
// corrección con un examen de varias páginas puede tardar más de un minuto.
export const maxDuration = 300;

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const startTime = Date.now();
    const { id } = await context.params;
    const auth = await requireAssessmentAccess(id);
    if (!auth.ok) return auth.response;
    let submissionForLog: string | null = null;

    try {
        // Los ADMIN no están sujetos al límite de correcciones del profesor.
        const limitCheck = await checkCorrectionLimit(auth.assessment.course.professorId);
        if (auth.session.role !== "ADMIN" && !limitCheck.allowed) {
            return NextResponse.json(
                {
                    success: false,
                    error: `Límite de correcciones IA alcanzado (${limitCheck.used}/${limitCheck.limit}). Contacta al administrador para ampliar el límite.`,
                },
                { status: 429 },
            );
        }

        const body = await request.json();
        const passingPercentage = Number(body?.passingPercentage ?? DEFAULT_PASSING_PCT);
        const submissionId = String(body?.submissionId ?? body?.recordId ?? "").trim();
        if (!submissionId) {
            return NextResponse.json({ success: false, error: "submissionId es requerido" }, { status: 400 });
        }

        submissionForLog = submissionId;
        const prepared = await prepareGrading(id, submissionId);
        const result = await runGrading(prepared, {
            passingPercentage,
            maxTokens: limitCheck.maxTokensPerCorrection,
        });
        await saveGrading(prepared, result, Date.now() - startTime);
        await logActivity({
            userId: auth.session.id,
            action: "grading.ai",
            courseId: auth.assessment.courseId,
            assessmentId: id,
            submissionId,
            details: { grade: result.nota, model: result.modelUsed, via: "individual", ms: Date.now() - startTime },
        });

        return NextResponse.json({
            success: true,
            evaluationId: id,
            asignatura: prepared.decision.subjectLabel,
            puntajeObtenido: result.totalScore,
            puntajeMaximo: result.maxScore,
            porcentaje: result.porcentaje,
            nota: result.nota,
            passingPercentage,
            retroalimentacion: result.generalFeedback,
            confidenceScore: result.confidenceScore,
            modelUsed: result.modelUsed,
            modelLabel: modelLabel(result.modelUsed),
            promptTokens: result.promptTokens,
            completionTokens: result.completionTokens,
            executionTimeMs: result.executionTimeMs,
        });
    } catch (error) {
        if (submissionForLog) {
            await logActivity({
                userId: auth.session.id,
                action: "grading.ai_failed",
                courseId: auth.assessment.courseId,
                assessmentId: id,
                submissionId: submissionForLog,
                details: { error: error instanceof Error ? error.message.slice(0, 300) : "error", via: "individual" },
            });
        }
        if (error instanceof GradingError) {
            return NextResponse.json({ success: false, error: error.message }, { status: error.status });
        }
        // 07-nov-2026: si el proveedor de IA falló (ya con los reintentos de
        // llmRetry.ts), una frase clara en vez del JSON crudo del proveedor.
        const { kind, retryable } = classifyProviderError(error);
        if (kind !== "otro") {
            const message = `No se pudo corregir con IA: ${describeProviderError(error)}.${retryable ? " Se reintentó sin éxito; prueba de nuevo en unos minutos." : ""}`;
            return NextResponse.json({ success: false, error: message }, { status: 502 });
        }
        const message = error instanceof Error ? error.message : "Error al evaluar con IA";
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
