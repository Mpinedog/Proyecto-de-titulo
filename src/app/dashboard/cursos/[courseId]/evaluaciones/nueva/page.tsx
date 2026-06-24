"use client";
import { use, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Plus, Trash2 } from "lucide-react";
import { Card, Button } from "@/components/common";

type CriteriaForm = { tempId: string; name: string; maxScore: number | ""; description: string; referenceAnswer: string };

function num(v: number | "") { return v === "" ? 0 : Number(v); }

export default function NuevaEvaluacionPage({ params }: { params: Promise<{ courseId: string }> }) {
    const { courseId } = use(params);
    const router = useRouter();
    const [step, setStep] = useState(1);

    // Step 1
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [maxTotalScore, setMaxTotalScore] = useState<number | "">(100);
    const [dueDate, setDueDate] = useState("");

    // Step 2
    const [criteriaList, setCriteriaList] = useState<CriteriaForm[]>([]);
    const [newName, setNewName] = useState("");
    const [newMaxScore, setNewMaxScore] = useState<number | "">(20);
    const [newDescription, setNewDescription] = useState("");
    const [newReferenceAnswer, setNewReferenceAnswer] = useState("");

    // Step 3
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    function addCriteria() {
        const name = newName.trim();
        if (!name || !newMaxScore || newMaxScore <= 0) {
            alert("Nombre y puntaje máximo son obligatorios.");
            return;
        }
        setCriteriaList((prev) => [
            ...prev,
            { tempId: `new-${prev.length}-${name}`, name, maxScore: Number(newMaxScore), description: newDescription.trim(), referenceAnswer: newReferenceAnswer.trim() },
        ]);
        setNewName(""); setNewMaxScore(20); setNewDescription(""); setNewReferenceAnswer("");
    }

    function removeCriteria(tempId: string) { setCriteriaList((prev) => prev.filter((c) => c.tempId !== tempId)); }

    function canGoStep2() { return title.trim().length > 0 && Number(maxTotalScore) > 0; }
    function canGoStep3() { return criteriaList.length > 0; }

    const totalCriteriaScore = criteriaList.reduce((s, c) => s + num(c.maxScore), 0);

    async function handleCreate() {
        setError("");
        setSaving(true);
        try {
            const evalRes = await fetch("/api/evaluations", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    courseId,
                    title: title.trim(),
                    description: description.trim() || null,
                    maxTotalScore: Number(maxTotalScore),
                    dueDate: dueDate || null,
                }),
            });
            const evalData = await evalRes.json() as { success: boolean; evaluation?: { id: string }; error?: string };
            if (!evalData.success || !evalData.evaluation) {
                setError(evalData.error ?? "Error al crear evaluación.");
                return;
            }

            const evalId = evalData.evaluation.id;

            const rubricRes = await fetch(`/api/evaluations/${evalId}/rubric`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    criterios: criteriaList.map((c) => ({
                        name: c.name,
                        maxScore: num(c.maxScore),
                        description: c.description || null,
                        referenceAnswer: c.referenceAnswer || null,
                    })),
                }),
            });

            const rubricData = await rubricRes.json() as { success: boolean; error?: string };
            if (!rubricData.success) {
                setError(rubricData.error ?? "Error al guardar rúbrica.");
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
                            {s === 1 ? "Información" : s === 2 ? "Rúbrica" : "Confirmar"}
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
                        <div className="col-md-6">
                            <label className="form-label fw-medium">Puntaje máximo <span className="text-danger">*</span></label>
                            <input className="form-control" type="number" min={1} value={maxTotalScore} onChange={(e) => setMaxTotalScore(e.target.value === "" ? "" : Number(e.target.value))} />
                        </div>
                        <div className="col-md-6">
                            <label className="form-label fw-medium">Fecha de entrega (opcional)</label>
                            <input className="form-control" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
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
                <div className="row g-3">
                    <div className="col-12 col-lg-5">
                        <Card className="border-0">
                            <h2 className="h5 fw-semibold mb-3">Agregar criterio</h2>
                            <div className="row g-2 mb-3">
                                <div className="col-12">
                                    <label className="form-label small">Nombre <span className="text-danger">*</span></label>
                                    <input className="form-control" placeholder="Ej: Argumentación" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addCriteria(); }} />
                                </div>
                                <div className="col-6">
                                    <label className="form-label small">Puntaje máx. <span className="text-danger">*</span></label>
                                    <input className="form-control" type="number" min={1} value={newMaxScore} onChange={(e) => setNewMaxScore(e.target.value === "" ? "" : Number(e.target.value))} />
                                </div>
                                <div className="col-6">
                                    <label className="form-label small">Descripción</label>
                                    <input className="form-control" placeholder="Qué se evalúa" value={newDescription} onChange={(e) => setNewDescription(e.target.value)} />
                                </div>
                                <div className="col-12">
                                    <label className="form-label small">Respuesta de referencia (pauta)</label>
                                    <textarea className="form-control" rows={2} placeholder="Respuesta esperada para la IA..." value={newReferenceAnswer} onChange={(e) => setNewReferenceAnswer(e.target.value)} />
                                </div>
                            </div>
                            <Button type="button" onClick={addCriteria} icon={<Plus size={16} />}>Agregar criterio</Button>
                        </Card>
                    </div>

                    <div className="col-12 col-lg-7">
                        <Card className="border-0">
                            <div className="d-flex justify-content-between align-items-center mb-3">
                                <h2 className="h5 fw-semibold mb-0">Criterios definidos</h2>
                                <span className="text-secondary small">Total: {totalCriteriaScore} pts</span>
                            </div>
                            {criteriaList.length === 0 ? (
                                <p className="text-secondary small mb-3">Sin criterios. Agrega al menos uno para continuar.</p>
                            ) : (
                                <div className="table-responsive mb-3">
                                    <table className="table table-sm align-middle mb-0">
                                        <thead><tr><th>Criterio</th><th className="text-center">Pts. máx</th><th><span className="visually-hidden">Acción</span></th></tr></thead>
                                        <tbody>
                                            {criteriaList.map((c) => (
                                                <tr key={c.tempId}>
                                                    <td>
                                                        <div className="fw-medium">{c.name}</div>
                                                        {c.description && <div className="text-secondary small">{c.description}</div>}
                                                    </td>
                                                    <td className="text-center">{c.maxScore}</td>
                                                    <td className="text-end">
                                                        <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => removeCriteria(c.tempId)} aria-label={`Eliminar ${c.name}`}>
                                                            <Trash2 size={13} />
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                        <tfoot className="table-light"><tr><td className="fw-semibold">Total</td><td className="fw-semibold text-center">{totalCriteriaScore}</td><td /></tr></tfoot>
                                    </table>
                                </div>
                            )}
                            <div className="d-flex justify-content-between align-items-center gap-2 mt-2">
                                <button type="button" className="btn btn-outline-secondary" onClick={() => setStep(1)}><ArrowLeft size={16} /> Anterior</button>
                                <button type="button" className="btn btn-primary d-flex align-items-center gap-2" disabled={!canGoStep3()} onClick={() => setStep(3)}>
                                    Siguiente <ArrowRight size={16} />
                                </button>
                            </div>
                        </Card>
                    </div>
                </div>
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
                        <div className="col-md-3">
                            <div className="p-3 bg-light rounded-3">
                                <div className="small text-secondary mb-1">Puntaje máx.</div>
                                <div className="fw-medium">{maxTotalScore}</div>
                            </div>
                        </div>
                        <div className="col-md-3">
                            <div className="p-3 bg-light rounded-3">
                                <div className="small text-secondary mb-1">Criterios</div>
                                <div className="fw-medium">{criteriaList.length}</div>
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

                    <div className="table-responsive mb-4">
                        <table className="table table-sm align-middle mb-0">
                            <thead><tr><th>Criterio</th><th className="text-center">Pts. máx</th><th>Descripción</th></tr></thead>
                            <tbody>
                                {criteriaList.map((c) => (
                                    <tr key={c.tempId}>
                                        <td className="fw-medium">{c.name}</td>
                                        <td className="text-center">{c.maxScore}</td>
                                        <td className="text-secondary small">{c.description || "—"}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {error && <div className="alert alert-danger py-2 small mb-3">{error}</div>}

                    <div className="d-flex justify-content-between align-items-center gap-2">
                        <button type="button" className="btn btn-outline-secondary" onClick={() => setStep(2)}><ArrowLeft size={16} /> Anterior</button>
                        <button type="button" className="btn btn-success d-flex align-items-center gap-2" disabled={saving} onClick={() => void handleCreate()}>
                            {saving ? <span className="spinner-border spinner-border-sm" role="status" /> : <Check size={16} />}
                            {saving ? "Creando..." : "Crear evaluación"}
                        </button>
                    </div>
                </Card>
            )}
        </div>
    );
}
