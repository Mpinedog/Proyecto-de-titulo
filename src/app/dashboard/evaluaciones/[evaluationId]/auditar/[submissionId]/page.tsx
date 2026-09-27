"use client";
import { use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, CheckCircle, Download, FileText, Upload, Brain, Save } from "lucide-react";
import { Card } from "@/components/common";
import { percentageToGrade } from "@/lib/grading";
import { effortLabel, modelLabel, thinkingLabel } from "@/lib/models";

type RubricCriteria = { id: string; name: string; maxScore: string | number; description: string | null };
type GradingDetail = {
    id: string;
    rubricCriteriaId: string;
    aiScore: string | number;
    aiFeedback: string;
    finalScore: string | number | null;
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

function SubmissionFile({ fileUrl }: { fileUrl: string }) {
    const filename = fileUrl.split("/").pop() ?? fileUrl;
    return (
        <div className="mb-3">
            {isImage(fileUrl) && (
                // 21-sep-2026: next/image con `fill` en vez de <img> — ver
                // .submission-file-frame en globals.css. unoptimized porque
                // fileUrl es un archivo servido por la propia app (no un
                // dominio remoto configurado en next.config), no porque no
                // se pueda optimizar.
                <div className="submission-file-frame mb-2">
                    <Image src={fileUrl} alt="Examen del estudiante" fill unoptimized sizes="100vw" className="submission-file-img" />
                </div>
            )}
            {isPdf(fileUrl) && (
                <iframe src={fileUrl} title="Examen PDF" className="w-100 rounded-3 mb-2 border-0 submission-file-pdf" />
            )}
            {!isImage(fileUrl) && !isPdf(fileUrl) && (
                <div className="d-flex align-items-center gap-2 p-3 bg-light rounded-3 mb-2">
                    <FileText size={28} className="text-secondary flex-shrink-0" />
                    <span className="text-secondary small">{filename}</span>
                </div>
            )}
            <a href={fileUrl} download={filename} className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-2">
                <Download size={14} /> Descargar prueba
            </a>
        </div>
    );
}

// Igual que en el resto de la app: la pauta se adjunta a la IA como imagen o
// PDF (sin OCR), así que puede mostrarse con el mismo tipo de preview.
function FilePreview({ fileUrl }: { fileUrl: string }) {
    const filename = fileUrl.split("/").pop() ?? fileUrl;
    if (isImage(fileUrl)) {
        return (
            <div className="submission-file-frame mb-2">
                <Image src={fileUrl} alt="Pauta de corrección" fill unoptimized sizes="100vw" className="submission-file-img" />
            </div>
        );
    }
    if (isPdf(fileUrl)) {
        return <iframe src={fileUrl} title="Pauta PDF" className="w-100 rounded-3 mb-2 border-0 submission-file-pdf" />;
    }
    return (
        <div className="d-flex align-items-center gap-2 p-2 bg-light rounded-3 mb-2">
            <FileText size={20} className="text-secondary flex-shrink-0" />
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
    // Editable state — corrección holística (30-ago-2026): un solo puntaje total
    const [totalScoreInput, setTotalScoreInput] = useState<number>(0);
    const [generalFeedback, setGeneralFeedback] = useState("");

    // UI state
    const [showCot, setShowCot] = useState(false);
    const [showRoute, setShowRoute] = useState(false);
    const [showPromptUsed, setShowPromptUsed] = useState(false);

    // Prompt editable antes de (re)corregir — se guarda a nivel de evaluación
    const [editSystemPrompt, setEditSystemPrompt] = useState("");
    const [editExtraContext, setEditExtraContext] = useState("");
    const [savingPrompt, setSavingPrompt] = useState(false);

    // Subir/cambiar la pauta usada para corregir (aplica a toda la evaluación)
    const [uploadingPauta, setUploadingPauta] = useState(false);
    const pautaInputRef = useRef<HTMLInputElement>(null);

    // (Re)correr la IA desde esta vista, con el prompt/pauta ya guardados
    const [running, setRunning] = useState(false);

    const loadSubmission = useCallback(async () => {
        setLoading(true);
        const res = await fetch(`/api/submissions/${submissionId}`);
        const data = await res.json() as { success: boolean; submission?: Submission };
        if (data.success && data.submission) {
            setSubmission(data.submission);
            const scores: Record<string, number> = {};
            data.submission.grading?.gradingDetails.forEach((d) => {
                scores[d.id] = num(d.aiScore);
            });
            setCriteriaScores(scores);
            setGeneralFeedback(data.submission.grading?.aiGeneralFeedback ?? "");
            setTotalScoreInput(num(data.submission.grading?.finalTotalScore ?? data.submission.grading?.aiTotalScore ?? 0));
            setEditSystemPrompt(data.submission.assessment.aiSystemPrompt ?? "");
            setEditExtraContext(data.submission.assessment.aiExtraContext ?? "");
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
    const computedGrade = maxTotal > 0 ? percentageToGrade((computedTotal / maxTotal) * 100) : 0;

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

    async function savePrompt() {
        if (!submission) return;
        setSavingPrompt(true);
        const res = await fetch(`/api/evaluations/${evaluationId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                title: submission.assessment.title,
                aiSystemPrompt: editSystemPrompt.trim() || null,
                aiExtraContext: editExtraContext.trim() || null,
            }),
        });
        const data = await res.json() as { success: boolean; error?: string };
        if (!data.success) {
            alert(data.error ?? "Error al guardar el prompt.");
        } else {
            setSubmission((prev) => prev ? {
                ...prev,
                assessment: {
                    ...prev.assessment,
                    aiSystemPrompt: editSystemPrompt.trim() || null,
                    aiExtraContext: editExtraContext.trim() || null,
                },
            } : prev);
        }
        setSavingPrompt(false);
    }

    // 09-sep-2026: además de subir/reemplazar el archivo, este endpoint ahora
    // también regenera la lista de preguntas (RubricCriteria) — ver
    // src/lib/pautaStructure.ts y la pestaña "Rúbrica" de la evaluación
    // (donde el profesor puede corregirla). Acá solo se refleja el resultado
    // en el estado local para que el desglose por pregunta de esta vista se
    // actualice sin recargar; la edición de esa lista se hace desde la
    // pestaña "Rúbrica", no desde esta consola.
    async function uploadPauta(file: File) {
        setUploadingPauta(true);
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch(`/api/evaluations/${evaluationId}/rubric/extract`, { method: "POST", body: fd });
        const data = await res.json() as { success: boolean; rubricFileUrl?: string; evaluation?: { rubricFileUrl: string | null; rubricCriteria: RubricCriteria[] }; structureWarning?: string | null; error?: string };
        if (!data.success) {
            alert(data.error ?? "Error al subir la pauta.");
        } else if (data.evaluation) {
            setSubmission((prev) => prev ? {
                ...prev,
                assessment: { ...prev.assessment, rubricFileUrl: data.evaluation!.rubricFileUrl, rubricCriteria: data.evaluation!.rubricCriteria },
            } : prev);
            if (data.structureWarning) alert(data.structureWarning);
        } else if (data.rubricFileUrl) {
            setSubmission((prev) => prev ? {
                ...prev,
                assessment: { ...prev.assessment, rubricFileUrl: data.rubricFileUrl! },
            } : prev);
        }
        setUploadingPauta(false);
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
    const confColor = (grading?.confidenceScore ?? 0) >= 0.8 ? "text-success" : "text-warning";
    const graderTrace = grading?.traces.find((t) => t.agentRole === "Grader");
    const latestVersion = grading?.versions[0];
    // 27-sep-2026: ruta del Router con que se corrigió la versión vigente.
    const routerTrace = grading?.traces.find((t) => t.agentRole === "Router" && t.gradingVersionId === latestVersion?.id);
    const routeSubject = latestVersion?.routingPolicy?.label ?? latestVersion?.subjectCategory ?? null;
    const pautaChanged = !!latestVersion?.pautaFileUrlUsed && latestVersion.pautaFileUrlUsed !== submission.assessment.rubricFileUrl;

    return (
        <div className="container-fluid px-0">
            <Link href={`/dashboard/evaluaciones/${evaluationId}`} className="btn btn-link text-decoration-none ps-0 mb-2 d-inline-flex align-items-center gap-2">
                <ArrowLeft size={16} /> {submission.assessment.title}
            </Link>

            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start gap-3 mb-4">
                <div>
                    <h1 className="h2 fw-bold mb-1">Auditar: {submission.student.name}</h1>
                    <p className="text-secondary mb-0">
                        {submission.assessment.course.name} — {submission.assessment.title}
                        {" · "}
                        <span className="fw-medium">Escala chilena: notas de 1.0 a 7.0</span>
                        {grading && (
                            <span className={`ms-2 small fw-medium ${confColor}`}>
                                Confianza IA: {Math.round((grading.confidenceScore ?? 0) * 100)}%
                            </span>
                        )}
                    </p>
                </div>
                {!saved && (
                    <div className="d-flex gap-2">
                        <button type="button" className="btn btn-outline-primary d-flex align-items-center gap-2" disabled={saving || !grading} onClick={() => void handleSave("approve")}>
                            {saving ? <span className="spinner-border spinner-border-sm" role="status" /> : <CheckCircle size={16} />}
                            Aprobar
                        </button>
                        <button type="button" className="btn btn-success d-flex align-items-center gap-2" disabled={saving || !grading} onClick={() => void handleSave("publish")}>
                            {saving ? <span className="spinner-border spinner-border-sm" role="status" /> : <ArrowRight size={16} />}
                            Aprobar y Publicar
                        </button>
                    </div>
                )}
                {saved && (
                    <Link href={`/dashboard/evaluaciones/${evaluationId}`} className="btn btn-success d-flex align-items-center gap-2">
                        <CheckCircle size={16} /> Guardado — Ver evaluación
                    </Link>
                )}
            </div>

            {error && <div className="alert alert-danger py-2 small mb-3">{error}</div>}

            <div className="row g-3">
                {/* Left panel: exam image/file (28-ago-2026: la IA corrige mirando esta imagen directamente, ya no hay transcripción OCR) */}
                <div className="col-12 col-lg-5">
                    <Card className="border-0 mb-3">
                        <div className="mb-3">
                            <h2 className="h6 fw-semibold mb-0">Respuesta del estudiante</h2>
                        </div>

                        {submission.fileUrl && <SubmissionFile fileUrl={submission.fileUrl} />}
                    </Card>

                    {/* ── Pauta de corrección: subir/cambiar (aplica a toda la evaluación) ── */}
                    <Card className="border-0 mb-3">
                        <div className="d-flex justify-content-between align-items-center mb-2">
                            <h2 className="h6 fw-semibold mb-0">Pauta de corrección</h2>
                            <input
                                ref={pautaInputRef}
                                type="file"
                                accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.doc,.docx"
                                className="d-none"
                                aria-label="Subir pauta de corrección"
                                onChange={(e) => { const f = e.target.files?.[0]; if (f) { void uploadPauta(f); e.target.value = ""; } }}
                            />
                            <button
                                type="button"
                                className="btn btn-outline-primary btn-sm d-flex align-items-center gap-2 flex-shrink-0"
                                disabled={uploadingPauta}
                                onClick={() => pautaInputRef.current?.click()}
                            >
                                {uploadingPauta ? <span className="spinner-border spinner-border-sm" role="status" /> : <Upload size={13} />}
                                {submission.assessment.rubricFileUrl ? "Reemplazar" : "Subir pauta"}
                            </button>
                        </div>
                        <p className="text-secondary small mb-2">
                            Se usa para corregir todas las entregas de esta evaluación, no solo esta.
                        </p>
                        {submission.assessment.rubricFileUrl
                            ? <FilePreview fileUrl={submission.assessment.rubricFileUrl} />
                            : <p className="text-secondary small mb-0">Sin pauta subida todavía — no se puede corregir con IA hasta subir una.</p>
                        }
                    </Card>
                </div>

                {/* Right panel: AI Proposal + Editable scores */}
                <div className="col-12 col-lg-7">
                    {/* ── Prompt de corrección: editable antes de (re)corregir ─────────── */}
                    <Card className="border-0 mb-3">
                        <div className="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                            <h2 className="h6 fw-semibold mb-0">Prompt de corrección</h2>
                            <button
                                type="button"
                                className="btn btn-primary btn-sm d-flex align-items-center gap-2"
                                disabled={running || !submission.assessment.rubricFileUrl}
                                title={!submission.assessment.rubricFileUrl ? "Sube la pauta primero" : undefined}
                                onClick={() => void runGrade()}
                            >
                                {running ? <span className="spinner-border spinner-border-sm" role="status" /> : <Brain size={14} />}
                                {grading ? "Re-calificar con IA" : "Corregir con IA"}
                            </button>
                        </div>
                        <p className="text-secondary small mb-2">
                            Este prompt (y la pauta de arriba) se guardan a nivel de toda la evaluación — se van a usar en esta y en futuras correcciones, hasta que los cambies de nuevo.
                        </p>
                        <div className="mb-2">
                            <label className="form-label small mb-1">Prompt del sistema (vacío = usa el prompt integrado por defecto)</label>
                            <textarea
                                className="form-control font-monospace"
                                rows={4}
                                style={{ fontSize: "0.8rem" }}
                                placeholder="Ej: Eres un corrector del ramo Cálculo II. Penaliza fuerte los errores conceptuales..."
                                value={editSystemPrompt}
                                onChange={(e) => setEditSystemPrompt(e.target.value)}
                            />
                        </div>
                        <div className="mb-2">
                            <label className="form-label small mb-1">Contexto/instrucciones adicionales</label>
                            <textarea
                                className="form-control"
                                rows={3}
                                placeholder="Ej: La pregunta 2 admite dos enfoques válidos, dar puntaje completo a ambos."
                                value={editExtraContext}
                                onChange={(e) => setEditExtraContext(e.target.value)}
                            />
                        </div>
                        <button
                            type="button"
                            className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-2"
                            disabled={savingPrompt}
                            onClick={() => void savePrompt()}
                        >
                            {savingPrompt ? <span className="spinner-border spinner-border-sm" role="status" /> : <Save size={13} />}
                            Guardar prompt
                        </button>

                        {/* Prompt REALMENTE usado en la última corrección (snapshot inmutable) */}
                        <div className="mt-3 pt-3 border-top">
                            <button
                                type="button"
                                className="btn btn-link btn-sm text-decoration-none p-0 d-flex align-items-center gap-1 text-secondary"
                                onClick={() => setShowPromptUsed((v) => !v)}
                            >
                                {showPromptUsed ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                {showPromptUsed ? "Ocultar" : "Ver"} el prompt usado en la última corrección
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
                        </div>
                    </Card>

                    <Card className="border-0 mb-3">
                        <div className="d-flex justify-content-between align-items-center mb-3">
                            <h2 className="h6 fw-semibold mb-0">Propuesta IA</h2>
                            <div className="d-flex gap-2 align-items-center">
                                <span className="small text-secondary fw-medium">
                                    Total: <strong className="text-dark">{computedTotal}</strong>/{maxTotal}
                                </span>
                                <span className={`app-soft-badge ${computedGrade >= 4 ? "bg-success-subtle text-success" : "bg-danger-subtle text-danger"} ms-1`}>
                                    Nota: {computedGrade.toFixed(1)}
                                </span>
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
                            <p className="text-secondary small">Esta entrega no tiene calificación IA aún — usa &quot;Corregir con IA&quot; arriba.</p>
                        ) : hasCriteria ? (
                            // ── Legado: entregas calificadas por criterio antes de la corrección holística ──
                            <div className="d-flex flex-column gap-2">
                                {details.map((detail) => {
                                    const maxScore = num(detail.rubricCriteria.maxScore);
                                    const currentScore = criteriaScores[detail.id] ?? num(detail.aiScore);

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

                                            <p className="text-secondary small mt-2 mb-1">{detail.aiFeedback}</p>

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

                    {/* General Feedback */}
                    <Card className="border-0">
                        <label className="form-label fw-medium small">Retroalimentación general</label>
                        <textarea
                            className="form-control"
                            rows={3}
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
                                        <CheckCircle size={14} /> Aprobar
                                    </button>
                                    <button type="button" className="btn btn-success btn-sm d-flex align-items-center gap-1" disabled={saving || !grading} onClick={() => void handleSave("publish")}>
                                        <ArrowRight size={14} /> Aprobar y Publicar
                                    </button>
                                </div>
                            )}
                        </div>
                    </Card>
                </div>
            </div>
        </div>
    );
}
