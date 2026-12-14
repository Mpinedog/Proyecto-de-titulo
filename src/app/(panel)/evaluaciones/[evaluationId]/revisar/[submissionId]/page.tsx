"use client";
import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, CheckCircle, Download, FileText, Brain } from "lucide-react";
import { Card } from "@/components/common";
import { DEFAULT_PASSING_PCT, percentageToGrade } from "@/lib/grading";
import { effortLabel, modelLabel, thinkingLabel } from "@/lib/models";
import { MAX_QUESTION_FEEDBACK_LENGTH, effectiveFeedback } from "@/lib/questionFeedback";
import { TranscriptionPanel } from "./TranscriptionPanel";

type RubricCriteria = { id: string; name: string; maxScore: string | number; description: string | null };
type GradingDetail = {
    id: string;
    rubricCriteriaId: string;
    aiScore: string | number;
    aiFeedback: string;
    finalScore: string | number | null;
    finalFeedback: string | null;
    rubricCriteria: RubricCriteria;
};
type EvaluationTraceItem = {
    id: string;
    agentRole: string;
    gradingVersionId: string | null;
    chainOfThought: string | null;
    thinking: string | null;
    notes: string | null;
    modelUsed: string;
    createdAt: string;
};
type GradingVersionItem = {
    id: string;
    versionNumber: number;
    modelUsed: string;
    systemPrompt: string | null;
    renderedUserPrompt: string | null;
    pautaFileUrlUsed: string | null;
    // Versiones anteriores al Router por asignatura (27-sep-2026).
    examType: string | null;
    subjectCategory: string | null;
    thinkingMode: string | null;
    effort: string | null;
    routingPolicy: { label: string } | null;
    temperature: number | null;
    createdAt: string;
};
type Grading = {
    id: string;
    aiTotalScore: string | number;
    aiGrade: string | number | null;
    aiGeneralFeedback: string;
    finalGeneralFeedback: string | null;
    finalTotalScore: string | number | null;
    finalGrade: string | number | null;
    status: string;
    confidenceScore: number;
    gradingDetails: GradingDetail[];
    traces: EvaluationTraceItem[];
    versions: GradingVersionItem[];
};
type Submission = {
    id: string;
    fileUrl: string | null;
    student: { id: string; name: string; email: string };
    assessment: {
        id: string;
        title: string;
        maxTotalScore: string | number;
        aiPassingPct: number | null;
        rubricFileUrl: string | null;
        aiSystemPrompt: string | null;
        aiExtraContext: string | null;
        course: { id: string; name: string; code: string };
        rubricCriteria: RubricCriteria[];
    };
    grading: Grading | null;
};

function num(v: string | number | null | undefined) { return v == null ? 0 : Number(v); }

function isImage(url: string) { return /\.(jpe?g|png|webp|gif)$/i.test(url); }
function isPdf(url: string) { return /\.pdf$/i.test(url); }

// Visor del examen o de la pauta (imagen o PDF, igual que como los lee la IA).
// 27-sep-2026: un solo componente para ambos, con la altura de la ventana
// (.audit-viewer-frame en globals.css) para no tener que bajar a buscarlos.
// next/image con `fill` y unoptimized: el archivo lo sirve la propia app.
function DocumentView({ fileUrl, label }: { fileUrl: string; label: string }) {
    const filename = fileUrl.split("/").pop() ?? fileUrl;
    if (isImage(fileUrl)) {
        return (
            <div className="audit-viewer-frame position-relative">
                <Image src={fileUrl} alt={label} fill unoptimized sizes="50vw" className="submission-file-img" />
            </div>
        );
    }
    if (isPdf(fileUrl)) {
        return <iframe src={fileUrl} title={label} className="w-100 rounded-3 border-0 audit-viewer-frame" />;
    }
    return (
        <div className="d-flex align-items-center gap-2 p-3 bg-light rounded-3">
            <FileText size={24} className="text-secondary flex-shrink-0" />
            <span className="text-secondary small">{filename}</span>
        </div>
    );
}

export default function AuditarPage({ params }: { params: Promise<{ evaluationId: string; submissionId: string }> }) {
    const { evaluationId, submissionId } = use(params);
    const [submission, setSubmission] = useState<Submission | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [error, setError] = useState("");

    // Editable state — corrección por criterio (legado, entregas de antes de
    // pasar a corrección holística)
    const [criteriaScores, setCriteriaScores] = useState<Record<string, number>>({});
    // 13-dic-2026: comentario de cada pregunta, editable; parte del de la IA.
    const [criteriaFeedback, setCriteriaFeedback] = useState<Record<string, string>>({});
    // Editable state — corrección holística (30-ago-2026): un solo puntaje total
    const [totalScoreInput, setTotalScoreInput] = useState<number>(0);
    const [generalFeedback, setGeneralFeedback] = useState("");

    // UI state
    const [showCot, setShowCot] = useState(false);
    const [showRoute, setShowRoute] = useState(false);
    const [showPromptUsed, setShowPromptUsed] = useState(false);
    const [viewerTab, setViewerTab] = useState<"examen" | "pauta">("examen");

    // (Re)correr la IA desde esta vista, con el prompt/pauta ya guardados
    const [running, setRunning] = useState(false);

    const loadSubmission = useCallback(async () => {
        setLoading(true);
        const res = await fetch(`/api/submissions/${submissionId}`);
        const data = await res.json() as { success: boolean; submission?: Submission };
        if (data.success && data.submission) {
            setSubmission(data.submission);
            const scores: Record<string, number> = {};
            const comments: Record<string, string> = {};
            data.submission.grading?.gradingDetails.forEach((d) => {
                comments[d.id] = effectiveFeedback(d);
                // Lo que ya revisó el profesor gana sobre la propuesta de la IA: si no,
                // al reabrir y guardar se sobrescribe su revisión. Recorregir limpia
                // estos campos (gradingService.ts), así que no quedan valores viejos.
                scores[d.id] = num(d.finalScore ?? d.aiScore);
            });
            setCriteriaScores(scores);
            setCriteriaFeedback(comments);
            setGeneralFeedback(data.submission.grading?.finalGeneralFeedback ?? data.submission.grading?.aiGeneralFeedback ?? "");
            setTotalScoreInput(num(data.submission.grading?.finalTotalScore ?? data.submission.grading?.aiTotalScore ?? 0));
        }
        setLoading(false);
    }, [submissionId]);

    // 21-sep-2026: se difiere a un microtask para que el setLoading(true)
    // inicial de loadSubmission no corra sincrónicamente dentro del efecto
    // — eslint react-hooks/set-state-in-effect (mismo patrón que en
    // admin/usuarios/page.tsx y dashboard/cursos/page.tsx).
    useEffect(() => { void Promise.resolve().then(loadSubmission); }, [loadSubmission]);

    const hasCriteria = (submission?.grading?.gradingDetails.length ?? 0) > 0;
    const computedTotal = hasCriteria
        ? Object.values(criteriaScores).reduce((a, b) => a + b, 0)
        : totalScoreInput;
    const maxTotal = submission ? num(submission.assessment.maxTotalScore) : 100;
    const computedGrade = maxTotal > 0 ? percentageToGrade((computedTotal / maxTotal) * 100, submission?.assessment.aiPassingPct ?? DEFAULT_PASSING_PCT) : 0;

    async function handleSave(action: "approve" | "publish") {
        if (!submission?.grading) return;
        setSaving(true);
        setError("");

        const res = await fetch(`/api/submissions/${submissionId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                action,
                finalTotalScore: computedTotal,
                finalGrade: computedGrade,
                finalGeneralFeedback: generalFeedback,
                ...(hasCriteria
                    ? {
                          criteriaScores: Object.entries(criteriaScores).map(([gradingDetailId, finalScore]) => ({
                              gradingDetailId,
                              finalScore,
                              ...(criteriaFeedback[gradingDetailId] !== undefined
                                  ? { finalFeedback: criteriaFeedback[gradingDetailId] }
                                  : {}),
                          })),
                      }
                    : {}),
            }),
        });

        const data = await res.json() as { success: boolean; error?: string };
        if (!data.success) {
            setError(data.error ?? "Error al guardar.");
        } else {
            setSaved(true);
        }
        setSaving(false);
    }

    async function runGrade() {
        setRunning(true);
        setError("");
        const res = await fetch(`/api/evaluations/${evaluationId}/grade`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ submissionId }),
        });
        const data = await res.json() as { success: boolean; error?: string };
        if (!data.success) setError(data.error ?? "Error al calificar.");
        else { setSaved(false); await loadSubmission(); }
        setRunning(false);
    }

    if (loading) return <div className="d-flex justify-content-center py-5"><div className="spinner-border text-primary" role="status" /></div>;
    if (!submission) return <p className="text-secondary">Entrega no encontrada.</p>;

    const grading = submission.grading;
    const details = grading?.gradingDetails ?? [];
    // 27-sep-2026: la "confianza" que autodeclara el modelo ya no se muestra
    // (no es una medida calibrada); se sigue guardando para analizarla en el benchmark.
    const graderTrace = grading?.traces.find((t) => t.agentRole === "Grader");
    const latestVersion = grading?.versions[0];
    // 27-sep-2026: ruta del Router con que se corrigió la versión vigente.
    const routerTrace = grading?.traces.find((t) => t.agentRole === "Router" && t.gradingVersionId === latestVersion?.id);
    const routeSubject = latestVersion?.routingPolicy?.label ?? latestVersion?.subjectCategory ?? null;
    const pautaChanged = !!latestVersion?.pautaFileUrlUsed && latestVersion.pautaFileUrlUsed !== submission.assessment.rubricFileUrl;

    return (
        <div className="container-fluid px-0">
            <Link href={`/evaluaciones/${evaluationId}`} className="btn btn-link text-decoration-none ps-0 mb-2 d-inline-flex align-items-center gap-2">
                <ArrowLeft size={16} /> {submission.assessment.title}
            </Link>

            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start gap-3 mb-4">
                <div>
                    <h1 className="h2 fw-bold mb-1">Revisar: {submission.student.name}</h1>
                    <p className="text-secondary mb-0">
                        {submission.assessment.course.name} — {submission.assessment.title}
                        {" · "}
                        <span className="fw-medium">Escala chilena: notas de 1.0 a 7.0</span>
                    </p>
                </div>
                {!saved && (
                    <div className="d-flex gap-2">
                        <button type="button" className="btn btn-outline-primary d-flex align-items-center gap-2" disabled={saving || !grading} onClick={() => void handleSave("approve")}>
                            {saving ? <span className="spinner-border spinner-border-sm" role="status" /> : <CheckCircle size={16} />}
                            Guardar revisión
                        </button>
                        <button type="button" className="btn btn-success d-flex align-items-center gap-2" disabled={saving || !grading} onClick={() => void handleSave("publish")}>
                            {saving ? <span className="spinner-border spinner-border-sm" role="status" /> : <ArrowRight size={16} />}
                            Guardar y publicar
                        </button>
                    </div>
                )}
                {saved && (
                    <Link href={`/evaluaciones/${evaluationId}`} className="btn btn-success d-flex align-items-center gap-2">
                        <CheckCircle size={16} /> Guardado — Ver evaluación
                    </Link>
                )}
            </div>

            {error && <div className="alert alert-danger py-2 small mb-3">{error}</div>}

            <div className="row g-3">
                {/* 27-sep-2026: visor único a la izquierda (examen o pauta, con
                    pestañas) que acompaña el scroll en pantallas grandes, y a la
                    derecha lo que el profesor hace en orden: revisar la propuesta,
                    escribir la retroalimentación y aprobar. El prompt quedó al
                    final, plegado. Antes cada tarjeta se estiraba a la altura de
                    toda su columna (Card con h-100) y la página era muy larga. */}
                <div className="col-12 col-lg-6">
                    <Card hover={false} className="border-0 audit-viewer">
                        <div className="d-flex justify-content-between align-items-center gap-2 mb-3 flex-wrap">
                            <div className="btn-group btn-group-sm" role="group" aria-label="Documento a mostrar">
                                <button type="button" className={`btn ${viewerTab === "examen" ? "btn-primary" : "btn-outline-primary"}`} onClick={() => setViewerTab("examen")}>
                                    Respuesta del estudiante
                                </button>
                                <button type="button" className={`btn ${viewerTab === "pauta" ? "btn-primary" : "btn-outline-primary"}`} onClick={() => setViewerTab("pauta")}>
                                    Pauta de corrección
                                </button>
                            </div>
                            {viewerTab === "examen" ? (
                                submission.fileUrl && (
                                    <a href={submission.fileUrl} download={submission.fileUrl.split("/").pop()} className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-2">
                                        <Download size={14} /> Descargar
                                    </a>
                                )
                            ) : (
                                <Link href={`/evaluaciones/${evaluationId}?tab=rubrica`} className="btn btn-outline-secondary btn-sm">
                                    Cambiar la pauta en la evaluación
                                </Link>
                            )}
                        </div>

                        {/* Los dos documentos quedan cargados y la pestaña solo
                            cambia cuál se ve: si se desmontaran, cada cambio de
                            pestaña volvería a descargar el PDF. El oculto usa
                            visibility (no display: none) para que el visor de
                            PDF del navegador mantenga su tamaño y no quede en blanco. */}
                        <div className="audit-viewer-stack">
                            <div className={`audit-viewer-layer ${viewerTab === "examen" ? "" : "is-hidden"}`} aria-hidden={viewerTab !== "examen"}>
                                {submission.fileUrl
                                    ? <DocumentView fileUrl={submission.fileUrl} label="Examen del estudiante" />
                                    : <p className="text-secondary small mb-0">Esta entrega no tiene archivo.</p>}
                            </div>
                            <div className={`audit-viewer-layer ${viewerTab === "pauta" ? "" : "is-hidden"}`} aria-hidden={viewerTab !== "pauta"}>
                                {submission.assessment.rubricFileUrl
                                    ? <DocumentView fileUrl={submission.assessment.rubricFileUrl} label="Pauta de corrección" />
                                    : <p className="text-secondary small mb-0">Sin pauta subida todavía: no se puede corregir con IA hasta subir una.</p>}
                            </div>
                        </div>
                        {viewerTab === "pauta" && submission.assessment.rubricFileUrl && (
                            <p className="text-secondary small mt-2 mb-0">La pauta se usa para corregir todas las entregas de esta evaluación, no solo esta.</p>
                        )}
                    </Card>
                </div>

                <div className="col-12 col-lg-6">
                    {/* 18-oct-2026: corrección en dos pasos — la transcripción
                        queda al lado del PDF para revisarla antes de calificar. */}
                    <TranscriptionPanel submissionId={submissionId} hasGrading={!!grading} refreshKey={latestVersion?.id ?? null} />

                    <Card hover={false} className="border-0 mb-3">
                        <div className="d-flex justify-content-between align-items-center gap-2 mb-3 flex-wrap">
                            <h2 className="h6 fw-semibold mb-0">Propuesta IA</h2>
                            <div className="d-flex gap-2 align-items-center">
                                <span className="small text-secondary fw-medium">
                                    Total: <strong className="text-dark">{computedTotal}</strong>/{maxTotal}
                                </span>
                                <span className={`app-soft-badge ${computedGrade >= 4 ? "bg-success-subtle text-success" : "bg-danger-subtle text-danger"}`}>
                                    Nota: {computedGrade.toFixed(1)}
                                </span>
                                <button
                                    type="button"
                                    className="btn btn-outline-primary btn-sm d-flex align-items-center gap-2"
                                    disabled={running || !submission.assessment.rubricFileUrl}
                                    title={!submission.assessment.rubricFileUrl ? "Sube la pauta primero" : undefined}
                                    onClick={() => void runGrade()}
                                >
                                    {running ? <span className="spinner-border spinner-border-sm" role="status" /> : <Brain size={14} />}
                                    {grading ? "Re-calificar" : "Corregir con IA"}
                                </button>
                            </div>
                        </div>

                        {/* 27-sep-2026: qué agente corrigió (ruta del Router) y por qué. */}
                        {grading && latestVersion && (
                            <div className="small text-secondary mb-3">
                                <div>
                                    {/* Toda versión desde el P1 tiene asignatura (aunque sea General);
                                        sin ella, la corrigió el Router anterior. */}
                                    Ruta: <strong>{routeSubject ?? `Router anterior, por palabras clave${latestVersion.examType ? ` (tipo ${latestVersion.examType})` : ""}`}</strong>
                                    {" → "}<strong>{modelLabel(latestVersion.modelUsed)}</strong>
                                    {latestVersion.thinkingMode && <>, {thinkingLabel(latestVersion.thinkingMode)}</>}
                                    {latestVersion.effort && <> (esfuerzo {effortLabel(latestVersion.effort)})</>}
                                </div>
                                {(routerTrace?.chainOfThought || graderTrace?.thinking || graderTrace?.notes) && (
                                    <button
                                        type="button"
                                        className="btn btn-link btn-sm text-decoration-none p-0 d-flex align-items-center gap-1 text-secondary small"
                                        onClick={() => setShowRoute((v) => !v)}
                                    >
                                        {showRoute ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                        {showRoute ? "Ocultar detalle de la ruta" : "Ver por qué esta ruta"}
                                    </button>
                                )}
                                {showRoute && (
                                    <div className="bg-light rounded-2 p-2 mt-1">
                                        {routerTrace?.chainOfThought && <p className="mb-1">Router: {routerTrace.chainOfThought}</p>}
                                        {graderTrace?.notes && <p className="mb-1">Nota: {graderTrace.notes}</p>}
                                        {graderTrace?.thinking && (
                                            <>
                                                <div className="fw-medium mt-2 mb-1">Razonamiento extendido (resumen)</div>
                                                <pre className="mb-0 text-secondary" style={{ fontSize: "0.7rem", whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{graderTrace.thinking}</pre>
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        {!grading ? (
                            <p className="text-secondary small">Esta entrega no tiene calificación IA aún — usa &quot;Corregir con IA&quot;.</p>
                        ) : hasCriteria ? (
                            // ── Legado: entregas calificadas por criterio antes de la corrección holística ──
                            <div className="d-flex flex-column gap-2">
                                {details.map((detail) => {
                                    const maxScore = num(detail.rubricCriteria.maxScore);
                                    const currentScore = criteriaScores[detail.id] ?? num(detail.finalScore ?? detail.aiScore);
                                    const comment = criteriaFeedback[detail.id] ?? effectiveFeedback(detail);

                                    return (
                                        <div key={detail.id} className="border rounded-3 p-3">
                                            <div className="d-flex justify-content-between align-items-start gap-2">
                                                <div className="flex-grow-1">
                                                    <div className="fw-medium small">{detail.rubricCriteria.name}</div>
                                                    {detail.rubricCriteria.description && (
                                                        <div className="text-secondary" style={{ fontSize: "0.75rem" }}>{detail.rubricCriteria.description}</div>
                                                    )}
                                                </div>
                                                <div className="d-flex align-items-center gap-2 flex-shrink-0">
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        max={maxScore}
                                                        step={0.5}
                                                        className="form-control form-control-sm text-center"
                                                        style={{ width: 70 }}
                                                        value={currentScore}
                                                        onChange={(e) => setCriteriaScores((prev) => ({ ...prev, [detail.id]: Math.min(maxScore, Math.max(0, Number(e.target.value))) }))}
                                                        title={`Calificación para ${detail.rubricCriteria.name} (máximo ${maxScore})`}
                                                    />
                                                    <span className="text-secondary small">/{maxScore}</span>
                                                    <span className={`badge ${currentScore >= maxScore * 0.5 ? "text-bg-success" : "text-bg-warning"}`} style={{ fontSize: "0.65rem" }}>
                                                        {Math.round((currentScore / (maxScore || 1)) * 100)}%
                                                    </span>
                                                </div>
                                            </div>

                                            <textarea
                                                className="form-control form-control-sm text-secondary mt-2"
                                                rows={2}
                                                maxLength={MAX_QUESTION_FEEDBACK_LENGTH}
                                                value={comment}
                                                onChange={(e) => setCriteriaFeedback((prev) => ({ ...prev, [detail.id]: e.target.value }))}
                                                aria-label={`Comentario para ${detail.rubricCriteria.name}`}
                                            />
                                            {comment.trim() !== detail.aiFeedback.trim() && (
                                                <div className="d-flex align-items-center gap-2 mt-1" style={{ fontSize: "0.72rem" }}>
                                                    <span className="text-secondary">Comentario editado por el profesor.</span>
                                                    <button
                                                        type="button"
                                                        className="btn btn-link btn-sm p-0"
                                                        style={{ fontSize: "0.72rem" }}
                                                        onClick={() => setCriteriaFeedback((prev) => ({ ...prev, [detail.id]: detail.aiFeedback }))}
                                                    >
                                                        Volver al de la IA
                                                    </button>
                                                </div>
                                            )}

                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            // ── Corrección holística (30-ago-2026): un solo puntaje total ──
                            <div>
                                <div className="d-flex align-items-center gap-2 mb-2">
                                    <label htmlFor="total-score" className="form-label small fw-medium mb-0">Puntaje total</label>
                                    <input
                                        id="total-score"
                                        type="number"
                                        min={0}
                                        max={maxTotal}
                                        step={0.5}
                                        className="form-control form-control-sm text-center"
                                        style={{ width: 90 }}
                                        value={totalScoreInput}
                                        onChange={(e) => setTotalScoreInput(Math.min(maxTotal, Math.max(0, Number(e.target.value))))}
                                    />
                                    <span className="text-secondary small">/{maxTotal}</span>
                                    <span className="text-secondary small ms-2">IA propuso: {num(grading.aiTotalScore).toFixed(1)}/{maxTotal}</span>
                                </div>

                                {graderTrace?.chainOfThought && (
                                    <>
                                        <button
                                            type="button"
                                            className="btn btn-link btn-sm text-decoration-none p-0 d-flex align-items-center gap-1 text-secondary small"
                                            onClick={() => setShowCot((v) => !v)}
                                        >
                                            {showCot ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                            {showCot ? "Ocultar razonamiento IA" : "Ver razonamiento IA"}
                                        </button>
                                        {showCot && (
                                            <div className="bg-light rounded-2 p-2 mt-1">
                                                <pre className="mb-0 text-secondary" style={{ fontSize: "0.7rem", whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{graderTrace.chainOfThought}</pre>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                    </Card>

                    <Card hover={false} className="border-0 mb-3">
                        <label className="form-label fw-medium small">Retroalimentación general</label>
                        <textarea
                            className="form-control audit-feedback"
                            rows={10}
                            placeholder="Retroalimentación para el estudiante..."
                            value={generalFeedback}
                            onChange={(e) => setGeneralFeedback(e.target.value)}
                        />
                        <div className="d-flex justify-content-between align-items-center mt-3 gap-2">
                            <div className="d-flex align-items-center gap-2">
                                <span className="text-secondary small">IA propuso:</span>
                                <span className="app-soft-badge bg-secondary-subtle text-secondary small">
                                    {num(grading?.aiTotalScore)}/{maxTotal} — Nota {num(grading?.aiGrade).toFixed(1)}
                                </span>
                            </div>
                            {!saved && (
                                <div className="d-flex gap-2">
                                    <button type="button" className="btn btn-outline-primary btn-sm d-flex align-items-center gap-1" disabled={saving || !grading} onClick={() => void handleSave("approve")}>
                                        <CheckCircle size={14} /> Guardar revisión
                                    </button>
                                    <button type="button" className="btn btn-success btn-sm d-flex align-items-center gap-1" disabled={saving || !grading} onClick={() => void handleSave("publish")}>
                                        <ArrowRight size={14} /> Guardar y publicar
                                    </button>
                                </div>
                            )}
                        </div>
                    </Card>

                    {/* 27-sep-2026: la pauta, el prompt y la configuración de IA se
                        editan solo en la evaluación (afectan a todas las entregas);
                        acá queda en solo lectura lo que se usó en esta corrección. */}
                    <Card hover={false} className="border-0">
                    <button
                        type="button"
                        className="btn btn-link btn-sm text-decoration-none p-0 d-flex align-items-center gap-1 text-secondary"
                        onClick={() => setShowPromptUsed((v) => !v)}
                    >
                        {showPromptUsed ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        {showPromptUsed ? "Ocultar" : "Ver"} el prompt y la configuración usados en esta corrección
                    </button>
                    {showPromptUsed && (
                        latestVersion ? (
                            <div className="mt-2">
                                <div className="d-flex gap-3 flex-wrap mb-2 small text-secondary">
                                    {routeSubject && <span>Asignatura: <strong>{routeSubject}</strong></span>}
                                    <span>Modelo: <strong>{modelLabel(latestVersion.modelUsed)}</strong></span>
                                    {latestVersion.thinkingMode && <span>Razonamiento: <strong>{thinkingLabel(latestVersion.thinkingMode)}</strong></span>}
                                    {latestVersion.effort && <span>Esfuerzo: <strong>{effortLabel(latestVersion.effort)}</strong></span>}
                                    {latestVersion.examType && <span>Tipo (Router anterior): <strong>{latestVersion.examType}</strong></span>}
                                    {latestVersion.temperature != null && <span>Temp: <strong>{latestVersion.temperature}</strong></span>}
                                </div>
                                {latestVersion.pautaFileUrlUsed && (
                                    <div className="small text-secondary mb-2">
                                        Pauta usada: <a href={latestVersion.pautaFileUrlUsed} target="_blank" rel="noreferrer">{latestVersion.pautaFileUrlUsed.split("/").pop()}</a>
                                        {pautaChanged && <span className="text-warning ms-1">(la pauta actual es distinta — fue reemplazada después de esta corrección)</span>}
                                    </div>
                                )}
                                <div className="mb-2">
                                    <div className="fw-medium small mb-1">Prompt del sistema</div>
                                    <pre className="bg-light rounded-2 p-2 mb-0 text-secondary" style={{ fontSize: "0.7rem", whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{latestVersion.systemPrompt || "(vacío)"}</pre>
                                </div>
                                <div>
                                    <div className="fw-medium small mb-1">Prompt de usuario</div>
                                    <pre className="bg-light rounded-2 p-2 mb-0 text-secondary" style={{ fontSize: "0.7rem", whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{latestVersion.renderedUserPrompt || "(no disponible — corrección anterior a este registro)"}</pre>
                                </div>
                            </div>
                        ) : (
                            <p className="text-secondary small mt-2 mb-0">Esta entrega todavía no se ha corregido con IA — no hay un prompt registrado.</p>
                        )
                    )}
                        <p className="text-secondary small mt-3 mb-0">
                            La pauta, el prompt y el modelo se cambian en la evaluación (pestañas{" "}
                            <Link href={`/evaluaciones/${evaluationId}?tab=rubrica`}>Rúbrica</Link> y{" "}
                            <Link href={`/evaluaciones/${evaluationId}?tab=config`}>Config IA</Link>), porque aplican a todas las entregas.
                        </p>
                    </Card>
                </div>
            </div>
        </div>
    );
}
