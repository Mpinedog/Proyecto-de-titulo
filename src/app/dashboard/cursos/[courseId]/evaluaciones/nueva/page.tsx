"use client";
import { use, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, FileText, Upload, X } from "lucide-react";
import { Card } from "@/components/common";

// 10-sep-2026: se eliminó el paso de "criterios" manuales del wizard. Con la
// corrección holística la pauta es la única fuente de CÓMO se corrige (la IA
// la lee completa en cada corrección, ver grader.ts) y el desglose de
// preguntas + puntaje máximo se extrae solo al subirla (ver
// /api/evaluations/[id]/rubric/extract y src/lib/pautaStructure.ts). Tipear
// criterios a mano acá duplicaba ese trabajo y no calzaba con el flujo real;
// si la extracción falla, el profesor los edita en la pestaña "Rúbrica" de la
// evaluación ya creada.
export default function NuevaEvaluacionPage({ params }: { params: Promise<{ courseId: string }> }) {
    const { courseId } = use(params);
    const router = useRouter();
    const [step, setStep] = useState(1);

    // Step 1
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");

    // Step 2
    const [pautaFile, setPautaFile] = useState<File | null>(null);
    const pautaInputRef = useRef<HTMLInputElement>(null);

    // Step 3
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [warning, setWarning] = useState("");
    const [createdId, setCreatedId] = useState("");

    function canGoStep2() { return title.trim().length > 0; }
    function canGoStep3() { return pautaFile !== null; }

    async function handleCreate() {
        setError("");
        setWarning("");
        setSaving(true);
        try {
            // 1) Crear la evaluación. El puntaje máximo no se pide acá: lo fija la
            // extracción de la pauta (suma de los puntajes de cada pregunta).
            const evalRes = await fetch("/api/evaluations", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    courseId,
                    title: title.trim(),
                    description: description.trim() || null,
                }),
            });
            const evalData = await evalRes.json() as { success: boolean; evaluation?: { id: string }; error?: string };
            if (!evalData.success || !evalData.evaluation) {
                setError(evalData.error ?? "Error al crear evaluación.");
                return;
            }

            const evalId = evalData.evaluation.id;
            setCreatedId(evalId);

            // 2) Subir la pauta. El endpoint la guarda como rubricFileUrl y, best
            // effort, extrae el desglose de preguntas + puntaje máximo.
            if (!pautaFile) {
                setError("Falta la pauta de corrección.");
                return;
            }
            const fd = new FormData();
            fd.append("file", pautaFile);
            const pautaRes = await fetch(`/api/evaluations/${evalId}/rubric/extract`, { method: "POST", body: fd });
            const pautaData = await pautaRes.json() as { success: boolean; structureWarning?: string | null; error?: string };

            if (!pautaData.success) {
                // La evaluación ya existe: no se pierde, solo quedó sin pauta.
                setError(`${pautaData.error ?? "Error al subir la pauta."} La evaluación se creó igual; puedes subir la pauta desde su pestaña "Rúbrica".`);
                return;
            }

            if (pautaData.structureWarning) {
                setWarning(pautaData.structureWarning);
                return;
            }

            router.push(`/dashboard/evaluaciones/${evalId}`);
        } catch {
            setError("Error de conexión.");
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="container-fluid px-0">
            <Link href={`/dashboard/cursos/${courseId}`} className="btn btn-link text-decoration-none ps-0 mb-2 d-inline-flex align-items-center gap-2">
                <ArrowLeft size={16} /> Volver al curso
            </Link>

            <div className="mb-4">
                <h1 className="h2 fw-bold mb-1">Nueva Evaluación</h1>
                <p className="text-secondary mb-0">Configura la evaluación en 3 pasos.</p>
            </div>

            {/* Stepper */}
            <div className="d-flex align-items-center gap-2 mb-4">
                {[1, 2, 3].map((s) => (
                    <span key={s} className="d-flex align-items-center gap-2">
                        <span className={`rounded-circle d-inline-flex align-items-center justify-content-center fw-bold ${s === step ? "bg-primary text-white" : s < step ? "bg-success text-white" : "bg-secondary-subtle text-secondary"}`} style={{ width: 28, height: 28, fontSize: "0.8rem" }}>
                            {s < step ? <Check size={13} /> : s}
                        </span>
                        <span className={`small ${s === step ? "fw-semibold" : "text-secondary"}`}>
                            {s === 1 ? "Información" : s === 2 ? "Pauta" : "Confirmar"}
                        </span>
                        {s < 3 && <span className="text-secondary">›</span>}
                    </span>
                ))}
            </div>

            {/* Step 1 */}
            {step === 1 && (
                <Card className="border-0">
                    <h2 className="h5 fw-semibold mb-4">Paso 1: Información básica</h2>
                    <div className="row g-3">
                        <div className="col-12">
                            <label className="form-label fw-medium">Título de la evaluación <span className="text-danger">*</span></label>
                            <input className="form-control" placeholder="Ej: Prueba Unidad 2 — Kant" value={title} onChange={(e) => setTitle(e.target.value)} />
                        </div>
                        <div className="col-12">
                            <label className="form-label fw-medium">Descripción (opcional)</label>
                            <textarea className="form-control" rows={2} placeholder="Instrucciones o contexto..." value={description} onChange={(e) => setDescription(e.target.value)} />
                        </div>
                    </div>
                    <div className="mt-4 d-flex justify-content-end">
                        <button type="button" className="btn btn-primary d-flex align-items-center gap-2" disabled={!canGoStep2()} onClick={() => setStep(2)}>
                            Siguiente <ArrowRight size={16} />
                        </button>
                    </div>
                </Card>
            )}

            {/* Step 2 */}
            {step === 2 && (
                <Card className="border-0">
                    <h2 className="h5 fw-semibold mb-1">Paso 2: Pauta de corrección</h2>
                    <p className="text-secondary small mb-4">
                        Sube la pauta (imagen o PDF, con o sin texto — sirve incluso escaneada) con las preguntas, respuestas esperadas y puntajes.
                        La IA la lee directo al corregir, junto con la prueba del alumno, y de ahí sale el desglose por pregunta y el puntaje total de la evaluación.
                    </p>

                    <input
                        ref={pautaInputRef}
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.doc,.docx"
                        className="d-none"
                        aria-label="Subir pauta de corrección"
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) setPautaFile(f); e.target.value = ""; }}
                    />

                    {pautaFile ? (
                        <div className="d-flex align-items-center gap-2 p-3 bg-light rounded-3 mb-3">
                            <FileText size={24} className="text-secondary flex-shrink-0" />
                            <span className="small flex-grow-1 text-break">{pautaFile.name}</span>
                            <button type="button" className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-2 flex-shrink-0" onClick={() => pautaInputRef.current?.click()}>
                                <Upload size={14} /> Reemplazar
                            </button>
                            <button type="button" className="btn btn-outline-danger btn-sm d-inline-flex align-items-center flex-shrink-0" aria-label="Quitar pauta" onClick={() => setPautaFile(null)}>
                                <X size={14} />
                            </button>
                        </div>
                    ) : (
                        <div className="p-4 bg-light rounded-3 text-center mb-3">
                            <p className="text-secondary small mb-3">Sin pauta seleccionada.</p>
                            <button type="button" className="btn btn-outline-primary d-inline-flex align-items-center gap-2" onClick={() => pautaInputRef.current?.click()}>
                                <Upload size={16} /> Seleccionar pauta
                            </button>
                        </div>
                    )}

                    <div className="d-flex justify-content-between align-items-center gap-2 mt-2">
                        <button type="button" className="btn btn-outline-secondary" onClick={() => setStep(1)}><ArrowLeft size={16} /> Anterior</button>
                        <button type="button" className="btn btn-primary d-flex align-items-center gap-2" disabled={!canGoStep3()} onClick={() => setStep(3)}>
                            Siguiente <ArrowRight size={16} />
                        </button>
                    </div>
                </Card>
            )}

            {/* Step 3 */}
            {step === 3 && (
                <Card className="border-0">
                    <h2 className="h5 fw-semibold mb-4">Paso 3: Confirmar y crear</h2>
                    <div className="row g-3 mb-4">
                        <div className="col-md-6">
                            <div className="p-3 bg-light rounded-3">
                                <div className="small text-secondary mb-1">Título</div>
                                <div className="fw-medium">{title}</div>
                            </div>
                        </div>
                        <div className="col-md-6">
                            <div className="p-3 bg-light rounded-3">
                                <div className="small text-secondary mb-1">Pauta</div>
                                <div className="fw-medium text-break">{pautaFile?.name ?? "—"}</div>
                            </div>
                        </div>
                        {description && (
                            <div className="col-12">
                                <div className="p-3 bg-light rounded-3">
                                    <div className="small text-secondary mb-1">Descripción</div>
                                    <div>{description}</div>
                                </div>
                            </div>
                        )}
                    </div>

                    <p className="text-secondary small mb-4">
                        Al crear, la pauta se sube y la IA extrae el desglose de preguntas y el puntaje máximo. Podrás revisarlo y editarlo en la pestaña «Rúbrica» de la evaluación.
                    </p>

                    {error && <div className="alert alert-danger py-2 small mb-3">{error}</div>}
                    {warning && <div className="alert alert-warning py-2 small mb-3">{warning}</div>}

                    <div className="d-flex justify-content-between align-items-center gap-2">
                        <button type="button" className="btn btn-outline-secondary" disabled={saving} onClick={() => setStep(2)}><ArrowLeft size={16} /> Anterior</button>
                        {createdId ? (
                            <Link href={`/dashboard/evaluaciones/${createdId}`} className="btn btn-primary d-flex align-items-center gap-2">
                                Ir a la evaluación <ArrowRight size={16} />
                            </Link>
                        ) : (
                            <button type="button" className="btn btn-success d-flex align-items-center gap-2" disabled={saving} onClick={() => void handleCreate()}>
                                {saving ? <span className="spinner-border spinner-border-sm" role="status" /> : <Check size={16} />}
                                {saving ? "Creando..." : "Crear evaluación"}
                            </button>
                        )}
                    </div>
                </Card>
            )}
        </div>
    );
}
