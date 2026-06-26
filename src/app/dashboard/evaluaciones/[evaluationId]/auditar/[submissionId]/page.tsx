"use client";
import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, CheckCircle, Eye, EyeOff, Download, FileText } from "lucide-react";
import { Card } from "@/components/common";
import { percentageToGrade } from "@/lib/grading";

type RubricCriteria = { id: string; name: string; maxScore: string | number; description: string | null };
type GradingDetail = {
    id: string;
    rubricCriteriaId: string;
    aiScore: string | number;
    aiFeedback: string;
    finalScore: string | number | null;
    rubricCriteria: RubricCriteria;
    traces?: { chainOfThought: string | null; modelUsed: string; agentRole: string }[];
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
};
type Submission = {
    id: string;
    fileUrl: string | null;
    ocrTranscript: string | null;
    student: { id: string; name: string; email: string };
    assessment: {
        id: string;
        title: string;
        maxTotalScore: string | number;
        course: { id: string; name: string; code: string };
        rubricCriteria: RubricCriteria[];
    };
    grading: Grading | null;
};

function num(v: string | number | null | undefined) { return v == null ? 0 : Number(v); }

function isImage(url: string) { return /\.(jpe?g|png|webp)$/i.test(url); }
function isPdf(url: string) { return /\.pdf$/i.test(url); }

function SubmissionFile({ fileUrl }: { fileUrl: string }) {
    const filename = fileUrl.split("/").pop() ?? fileUrl;
    return (
        <div className="mb-3">
            {isImage(fileUrl) && (
                <img src={fileUrl} alt="Examen del estudiante" className="img-fluid rounded-3 mb-2 w-100 submission-file-img" />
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

export default function AuditarPage({ params }: { params: Promise<{ evaluationId: string; submissionId: string }> }) {
    const { evaluationId, submissionId } = use(params);
    const [submission, setSubmission] = useState<Submission | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [error, setError] = useState("");

    // Editable state
    const [criteriaScores, setCriteriaScores] = useState<Record<string, number>>({});
    const [generalFeedback, setGeneralFeedback] = useState("");

    // UI state
    const [showOcr, setShowOcr] = useState(true);
    const [showCot, setShowCot] = useState(false);
    const [expandedCriterion, setExpandedCriterion] = useState<string | null>(null);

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
        }
        setLoading(false);
    }, [submissionId]);

    useEffect(() => { void loadSubmission(); }, [loadSubmission]);

    const computedTotal = Object.values(criteriaScores).reduce((a, b) => a + b, 0);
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
                criteriaScores: Object.entries(criteriaScores).map(([gradingDetailId, finalScore]) => ({
                    gradingDetailId,
                    finalScore,
                })),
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

    if (loading) return <div className="d-flex justify-content-center py-5"><div className="spinner-border text-primary" role="status" /></div>;
    if (!submission) return <p className="text-secondary">Entrega no encontrada.</p>;

    const grading = submission.grading;
    const details = grading?.gradingDetails ?? [];
    const confColor = (grading?.confidenceScore ?? 0) >= 0.8 ? "text-success" : "text-warning";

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
                {/* Left panel: OCR / Image */}
                <div className="col-12 col-lg-5">
                    <Card className="border-0">
                        <div className="d-flex justify-content-between align-items-center mb-3">
                            <h2 className="h6 fw-semibold mb-0">Respuesta del estudiante</h2>
                            <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" onClick={() => setShowOcr((v) => !v)}>
                                {showOcr ? <EyeOff size={13} /> : <Eye size={13} />}
                                {showOcr ? "Ocultar" : "Mostrar"}
                            </button>
                        </div>

                        {submission.fileUrl && <SubmissionFile fileUrl={submission.fileUrl} />}

                        {showOcr && (
                            <div className="bg-light rounded-3 p-3" style={{ maxHeight: 400, overflowY: "auto" }}>
                                <pre className="mb-0 small text-secondary" style={{ whiteSpace: "pre-wrap", fontFamily: "inherit" }}>
                                    {submission.ocrTranscript ?? "Sin transcripción OCR disponible."}
                                </pre>
                            </div>
                        )}
                    </Card>
                </div>

                {/* Right panel: AI Proposal + Editable scores */}
                <div className="col-12 col-lg-7">
                    <Card className="border-0 mb-3">
                        <div className="d-flex justify-content-between align-items-center mb-3">
                            <h2 className="h6 fw-semibold mb-0">Propuesta IA por criterio</h2>
                            <div className="d-flex gap-2 align-items-center">
                                <span className="small text-secondary fw-medium">
                                    Total: <strong className="text-dark">{computedTotal}</strong>/{maxTotal}
                                </span>
                                <span className={`app-soft-badge ${computedGrade >= 4 ? "bg-success-subtle text-success" : "bg-danger-subtle text-danger"} ms-1`}>
                                    Nota: {computedGrade.toFixed(1)}
                                </span>
                            </div>
                        </div>

                        {!grading ? (
                            <p className="text-secondary small">Esta entrega no tiene calificación IA aún.</p>
                        ) : (
                            <div className="d-flex flex-column gap-2">
                                {details.map((detail) => {
                                    const maxScore = num(detail.rubricCriteria.maxScore);
                                    const isExpanded = expandedCriterion === detail.id;
                                    const currentScore = criteriaScores[detail.id] ?? num(detail.aiScore);
                                    const cotText = detail.traces?.[0]?.chainOfThought;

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

                                            {cotText && (
                                                <>
                                                    <button
                                                        type="button"
                                                        className="btn btn-link btn-sm text-decoration-none p-0 d-flex align-items-center gap-1 text-secondary small"
                                                        onClick={() => setExpandedCriterion((prev) => prev === detail.id ? null : detail.id)}
                                                    >
                                                        {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                                        {isExpanded ? "Ocultar razonamiento IA" : "Ver razonamiento IA"}
                                                    </button>
                                                    {isExpanded && (
                                                        <div className="bg-light rounded-2 p-2 mt-1">
                                                            <pre className="mb-0 text-secondary" style={{ fontSize: "0.7rem", whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{cotText}</pre>
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </Card>

                    {/* Chain of thought toggle (global) */}
                    {details.some((d) => d.traces?.[0]?.chainOfThought) && (
                        <Card className="border-0 mb-3">
                            <div className="d-flex justify-content-between align-items-center">
                                <span className="small fw-medium">Ver todo el razonamiento IA</span>
                                <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" onClick={() => setShowCot((v) => !v)}>
                                    {showCot ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                    {showCot ? "Colapsar" : "Expandir"}
                                </button>
                            </div>
                            {showCot && (
                                <div className="bg-light rounded-2 p-2 mt-2" style={{ maxHeight: 300, overflowY: "auto" }}>
                                    {details.map((d) => d.traces?.[0]?.chainOfThought ? (
                                        <div key={d.id} className="mb-2">
                                            <div className="fw-medium small mb-1">{d.rubricCriteria.name}</div>
                                            <pre className="mb-0 text-secondary" style={{ fontSize: "0.7rem", whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{d.traces[0].chainOfThought}</pre>
                                        </div>
                                    ) : null)}
                                </div>
                            )}
                        </Card>
                    )}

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
