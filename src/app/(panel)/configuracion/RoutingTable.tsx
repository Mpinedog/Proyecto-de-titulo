"use client";
import { useEffect, useState } from "react";
import { Pencil, Plus, RotateCcw, Route as RouteIcon, Save, Trash2 } from "lucide-react";
import { Card } from "@/components/common";

// 06-nov-2026: edición de la tabla de ruteo del Agente Router (solo ADMIN).
// Cada fila es una asignatura con su agente corrector: modelo, razonamiento,
// temperatura, guía de corrección y si usa dos pasos / herramientas. El Agente
// de pauta clasifica cada pauta en una de estas asignaturas, así que una ruta
// nueva queda disponible de inmediato.

type ModelOption = {
    id: string; label: string; provider: string; providerLabel: string; available: boolean;
    supportsTemperature: boolean; efforts: string[]; preview: boolean; pricing: { input: number; output: number }; toolsCapable: boolean;
};
type Defaults = { label: string; model: string; thinking: string; effort: string | null; temperature: number | null; guidance: string; twoStep: boolean; tools: boolean };
type Policy = {
    id: string; subject: string; label: string; model: string; modelLabel: string; thinking: string; effort: string | null;
    temperature: number | null; guidance: string; twoStep: boolean; tools: boolean; source: string; notes: string | null;
    updatedAt: string; assessments: number; isDefault: boolean; defaults: Defaults | null;
};
type Form = {
    id: string | null; subject: string; subjectTouched: boolean; label: string; model: string; thinking: string; effort: string;
    temperature: string; guidance: string; twoStep: boolean; tools: boolean; notes: string;
};

const SOURCE_LABEL: Record<string, string> = { default: "por defecto", benchmark: "benchmark", manual: "editada a mano" };

function keyFromLabel(label: string) {
    return label.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
}

function toForm(p: Policy): Form {
    return {
        id: p.id, subject: p.subject, subjectTouched: true, label: p.label, model: p.model, thinking: p.thinking, effort: p.effort ?? "",
        temperature: p.temperature === null ? "" : String(p.temperature), guidance: p.guidance, twoStep: p.twoStep, tools: p.tools, notes: p.notes ?? "",
    };
}

export function RoutingTable() {
    const [policies, setPolicies] = useState<Policy[] | null>(null);
    const [models, setModels] = useState<ModelOption[]>([]);
    const [form, setForm] = useState<Form | null>(null);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{ kind: "success" | "danger" | "warning"; text: string } | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);

    async function load() {
        const res = await fetch("/api/routing-policies", { cache: "no-store" });
        const d = await res.json().catch(() => null);
        if (!d?.success) throw new Error(d?.error ?? "No se pudo cargar la tabla de ruteo");
        setPolicies(d.policies);
        setModels(d.models ?? []);
        return d.policies as Policy[];
    }

    useEffect(() => {
        fetch("/api/routing-policies", { cache: "no-store" })
            .then((r) => r.json())
            .then((d) => {
                if (!d?.success) throw new Error(d?.error ?? "No se pudo cargar la tabla de ruteo");
                setPolicies(d.policies);
                setModels(d.models ?? []);
            })
            .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : "No se pudo cargar"));
    }, []);

    const modelOf = (id: string) => models.find((m) => m.id === id);
    const editing = form?.id ? policies?.find((p) => p.id === form.id) ?? null : null;

    function startNew() {
        const general = policies?.find((p) => p.subject === "general");
        setMessage(null);
        setForm({
            id: null, subject: "", subjectTouched: false, label: "", model: general?.model ?? models[0]?.id ?? "", thinking: "off", effort: "",
            temperature: "", guidance: "", twoStep: false, tools: false, notes: "",
        });
    }

    async function save() {
        if (!form) return;
        setSaving(true);
        setMessage(null);
        try {
            const body = {
                subject: form.subject, label: form.label, model: form.model, thinking: form.thinking, effort: form.effort || null,
                temperature: form.temperature.trim() === "" ? null : form.temperature, guidance: form.guidance,
                twoStep: form.twoStep, tools: form.tools, notes: form.notes,
            };
            const res = await fetch(form.id ? `/api/routing-policies/${form.id}` : "/api/routing-policies", {
                method: form.id ? "PATCH" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            const d = await res.json().catch(() => null);
            if (!d?.success) throw new Error(d?.error ?? `Error ${res.status}`);
            await load();
            setForm(null);
            const warnings: string[] = d.warnings ?? [];
            setMessage({
                kind: warnings.length ? "warning" : "success",
                text: `Ruta «${form.label}» ${form.id ? "actualizada" : "creada"}. Rige desde la próxima corrección.${warnings.length ? ` Ojo: ${warnings.join(" ")}` : ""}`,
            });
        } catch (e) {
            setMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo guardar" });
        } finally {
            setSaving(false);
        }
    }

    async function remove(p: Policy) {
        const extra = p.assessments ? ` Sus ${p.assessments} evaluaciones quedan sin asignatura y se corrigen con la política General.` : "";
        if (!window.confirm(`¿Borrar la ruta «${p.label}»?${extra}`)) return;
        const res = await fetch(`/api/routing-policies/${p.id}`, { method: "DELETE" });
        const d = await res.json().catch(() => null);
        if (!d?.success) {
            setMessage({ kind: "danger", text: d?.error ?? "No se pudo borrar" });
            return;
        }
        await load();
        setForm(null);
        setMessage({ kind: "success", text: `Ruta «${p.label}» borrada.` });
    }

    function resetToDefaults() {
        if (!form || !editing?.defaults) return;
        const d = editing.defaults;
        setForm({ ...form, label: d.label, model: d.model, thinking: d.thinking, effort: d.effort ?? "", temperature: d.temperature === null ? "" : String(d.temperature), guidance: d.guidance, twoStep: d.twoStep, tools: d.tools });
    }

    const fm = form ? modelOf(form.model) : undefined;
    const set = (patch: Partial<Form>) => form && setForm({ ...form, ...patch });

    return (
        <Card hover={false} className="border-0">
            <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap mb-2">
                <div>
                    <h2 className="h5 fw-semibold d-flex align-items-center gap-2 mb-1"><RouteIcon size={18} /> Tabla de ruteo (Agente Router)</h2>
                    <p className="text-secondary small mb-0" style={{ maxWidth: 820 }}>
                        Cada fila es una asignatura con su agente corrector. Al subir una pauta, el Agente de pauta la clasifica en una de estas asignaturas (o el profesor la fija) y el Router toma de acá el modelo, el razonamiento, la temperatura, la guía de corrección y si se corrige en uno o dos pasos. Sin asignatura, se usa General.
                    </p>
                </div>
                <button type="button" className="btn btn-primary btn-sm d-flex align-items-center gap-1" disabled={!policies || saving} onClick={startNew}>
                    <Plus size={14} /> Nueva ruta
                </button>
            </div>
            <div className="alert alert-warning py-2 small">
                Los cambios rigen <strong>en producción</strong> desde la próxima corrección de todas las evaluaciones de esa asignatura. Las notas ya corregidas no cambian: cada versión guarda la ruta con la que se corrigió. Para probar antes una configuración sin afectar a nadie, usa la Corrección rápida.
            </div>
            {message && <div className={`alert alert-${message.kind} py-2 small`}>{message.text}</div>}
            {loadError && <div className="alert alert-danger py-2 small">{loadError}</div>}
            {!policies && !loadError && <div className="spinner-border spinner-border-sm text-primary" role="status" />}

            {policies && (
                <div className="table-responsive">
                    <table className="table table-sm table-hover small align-middle mb-0" style={{ fontVariantNumeric: "tabular-nums" }}>
                        <thead>
                            <tr className="text-secondary">
                                <th>Asignatura</th><th>Modelo del Grader</th><th>Razonamiento</th><th className="text-end">Temperatura</th>
                                <th>Pasos</th><th>Herramientas</th><th>Origen</th><th className="text-end">Evaluaciones</th><th>Actualizada</th><th />
                            </tr>
                        </thead>
                        <tbody>
                            {policies.map((p) => {
                                const m = modelOf(p.model);
                                return (
                                    <tr key={p.id} className={form?.id === p.id ? "table-active" : ""}>
                                        <td><div className="fw-medium">{p.label}</div><div className="text-secondary font-monospace" style={{ fontSize: "0.72rem" }}>{p.subject}</div></td>
                                        <td>{p.modelLabel}{m && !m.available && <span className="badge text-bg-danger ms-1">sin clave</span>}</td>
                                        <td>{p.thinking === "adaptive" ? `sí${p.effort ? ` · ${p.effort}` : ""}` : p.effort ? `no · ${p.effort}` : "no"}</td>
                                        <td className="text-end">{p.temperature === null ? "del modelo" : m && !m.supportsTemperature ? <span className="text-secondary" title="Este modelo no acepta temperatura: se omite">{p.temperature} (no aplica)</span> : p.temperature}</td>
                                        <td>{p.twoStep ? "dos" : "uno"}</td>
                                        <td>{p.tools ? (p.twoStep && m?.toolsCapable ? "sí" : <span className="text-secondary" title="Requieren dos pasos y un modelo Gemini (o de Bedrock que las acepte)">sí (sin efecto)</span>) : "no"}</td>
                                        <td><span className={`badge ${p.source === "manual" ? "text-bg-warning" : "text-bg-light border"}`}>{SOURCE_LABEL[p.source] ?? p.source}</span></td>
                                        <td className="text-end">{p.assessments}</td>
                                        <td className="text-secondary text-nowrap">{new Date(p.updatedAt).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" })}</td>
                                        <td className="text-end">
                                            <button type="button" className="btn btn-link btn-sm p-0" title="Editar" onClick={() => { setMessage(null); setForm(toForm(p)); }}><Pencil size={14} /></button>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {form && (
                <div className="border rounded-3 p-3 mt-3 d-flex flex-column gap-3">
                    <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap">
                        <h3 className="h6 fw-semibold mb-0">{form.id ? `Editar «${editing?.label ?? form.label}»` : "Nueva ruta"}</h3>
                        {editing && <span className="small text-secondary">{editing.assessments} {editing.assessments === 1 ? "evaluación usa" : "evaluaciones usan"} esta ruta</span>}
                    </div>
                    <div className="row g-3">
                        <div className="col-12 col-md-5">
                            <label className="form-label small fw-medium mb-1" htmlFor="rt-label">Asignatura</label>
                            <input id="rt-label" className="form-control form-control-sm" maxLength={80} value={form.label} placeholder="p. ej. Física I"
                                onChange={(e) => set({ label: e.target.value, ...(form.id || form.subjectTouched ? {} : { subject: keyFromLabel(e.target.value) }) })} />
                            <div className="form-text">El nombre que ve el profesor y que el Agente de pauta usa para clasificar la pauta: que sea claro.</div>
                        </div>
                        <div className="col-12 col-md-3">
                            <label className="form-label small fw-medium mb-1" htmlFor="rt-key">Clave</label>
                            <input id="rt-key" className="form-control form-control-sm font-monospace" value={form.subject} disabled={!!form.id}
                                onChange={(e) => set({ subject: e.target.value, subjectTouched: true })} />
                            <div className="form-text">{form.id ? "No se cambia: la usan las evaluaciones." : "Minúsculas, números y _. Se arma sola desde el nombre."}</div>
                        </div>
                        <div className="col-12 col-md-4">
                            <label className="form-label small fw-medium mb-1" htmlFor="rt-model">Modelo del Grader</label>
                            <select id="rt-model" className="form-select form-select-sm" value={form.model}
                                onChange={(e) => { const m = modelOf(e.target.value); set({ model: e.target.value, effort: m?.efforts.includes(form.effort) ? form.effort : "" }); }}>
                                {models.map((m) => (
                                    <option key={m.id} value={m.id}>{m.label} · {m.providerLabel}{m.preview ? " · preview" : ""}{m.available ? "" : " · sin clave"}</option>
                                ))}
                            </select>
                            {fm && <div className="form-text">US$ {fm.pricing.input} entrada / US$ {fm.pricing.output} salida por millón de tokens.{!fm.available && <span className="text-danger"> Falta la clave de este proveedor: las correcciones fallarían.</span>}</div>}
                        </div>
                        <div className="col-6 col-md-3">
                            <label className="form-label small fw-medium mb-1" htmlFor="rt-thinking">Razonamiento extendido</label>
                            <select id="rt-thinking" className="form-select form-select-sm" value={form.thinking} onChange={(e) => set({ thinking: e.target.value })}>
                                <option value="off">No (mínimo)</option><option value="adaptive">Sí</option>
                            </select>
                            <div className="form-text">Piensa antes de responder: más preciso en problemas difíciles, pero más lento y caro (el razonamiento se cobra como salida).</div>
                        </div>
                        <div className="col-6 col-md-3">
                            <label className="form-label small fw-medium mb-1" htmlFor="rt-effort">Esfuerzo</label>
                            <select id="rt-effort" className="form-select form-select-sm" value={form.effort} onChange={(e) => set({ effort: e.target.value })}>
                                <option value="">Por defecto del modelo</option>
                                {(fm?.efforts ?? []).map((e) => <option key={e} value={e}>{e}</option>)}
                            </select>
                            <div className="form-text">Cuánto razona. Solo los niveles que acepta el modelo elegido.</div>
                        </div>
                        <div className="col-6 col-md-2">
                            <label className="form-label small fw-medium mb-1" htmlFor="rt-temp">Temperatura</label>
                            <input id="rt-temp" className="form-control form-control-sm" inputMode="decimal" placeholder="del modelo" value={form.temperature} onChange={(e) => set({ temperature: e.target.value })} />
                            <div className="form-text">{fm && !fm.supportsTemperature ? <span className="text-warning-emphasis">Este modelo no la acepta: se omite.</span> : "0 a 2. Baja = correcciones más parecidas entre sí."}</div>
                        </div>
                        <div className="col-6 col-md-4 d-flex flex-column gap-2 pt-md-4">
                            <div className="form-check">
                                <input id="rt-two" className="form-check-input" type="checkbox" checked={form.twoStep} onChange={(e) => set({ twoStep: e.target.checked })} />
                                <label className="form-check-label small" htmlFor="rt-two">Dos pasos (transcribir y después corregir)</label>
                            </div>
                            <div className="form-check">
                                <input id="rt-tools" className="form-check-input" type="checkbox" checked={form.tools} onChange={(e) => set({ tools: e.target.checked })} />
                                <label className="form-check-label small" htmlFor="rt-tools">Herramientas de cálculo</label>
                            </div>
                            {form.tools && (!form.twoStep || !fm?.toolsCapable) && <div className="form-text text-warning-emphasis mt-0">Solo funcionan en dos pasos y con un modelo Gemini (o de Bedrock que las acepte).</div>}
                        </div>
                        <div className="col-12">
                            <div className="d-flex justify-content-between align-items-end mb-1">
                                <label className="form-label small fw-medium mb-0" htmlFor="rt-guidance">Guía de corrección</label>
                                {!form.id && !form.guidance && form.label.trim() && (
                                    <button type="button" className="btn btn-link btn-sm p-0" onClick={() => set({ guidance: `GUÍA DE CORRECCIÓN — ${form.label.trim().toUpperCase()}\n` + (policies?.find((p) => p.subject === "general")?.guidance.split("\n").slice(1).join("\n") ?? "") })}>
                                        Partir de las reglas de General
                                    </button>
                                )}
                            </div>
                            <textarea id="rt-guidance" className="form-control form-control-sm font-monospace" rows={12} style={{ fontSize: "0.78rem" }} value={form.guidance} onChange={(e) => set({ guidance: e.target.value })} />
                            <div className="form-text">Va al final del system prompt del Grader (la variable <code>{"{{guia_asignatura}}"}</code>): criterios propios de la asignatura, como arrastre de error, métodos exigidos y formas equivalentes aceptadas.</div>
                        </div>
                        <div className="col-12">
                            <label className="form-label small fw-medium mb-1" htmlFor="rt-notes">Notas (por qué esta configuración)</label>
                            <textarea id="rt-notes" className="form-control form-control-sm" rows={2} value={form.notes} placeholder="p. ej. «Probado en la corrección rápida con los exámenes de la Prueba 1»" onChange={(e) => set({ notes: e.target.value })} />
                        </div>
                    </div>
                    <div className="d-flex justify-content-between gap-2 flex-wrap">
                        <div className="d-flex gap-2">
                            {editing?.defaults && (
                                <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" onClick={resetToDefaults} title="Carga los valores de fábrica en el formulario; se aplican al guardar">
                                    <RotateCcw size={13} /> Valores de fábrica
                                </button>
                            )}
                            {editing && !editing.isDefault && (
                                <button type="button" className="btn btn-outline-danger btn-sm d-flex align-items-center gap-1" onClick={() => void remove(editing)}><Trash2 size={13} /> Borrar ruta</button>
                            )}
                        </div>
                        <div className="d-flex gap-2">
                            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setForm(null)}>Cancelar</button>
                            <button type="button" className="btn btn-primary btn-sm d-flex align-items-center gap-1" disabled={saving || !form.label.trim() || !form.guidance.trim()} onClick={() => void save()}>
                                {saving ? <span className="spinner-border spinner-border-sm" role="status" /> : <Save size={13} />} {form.id ? "Guardar cambios" : "Crear ruta"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </Card>
    );
}
