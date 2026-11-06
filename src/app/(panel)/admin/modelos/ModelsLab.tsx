"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, Cpu, KeyRound, Pencil, Play, Plus, Save, Trash2, XCircle } from "lucide-react";

// 06-nov-2026: alta, prueba y edición de modelos de Amazon Bedrock (tabla
// bedrock_models; API en /api/admin/bedrock-models). Ver src/lib/bedrockCatalog.ts.

type BedrockRow = {
    id: string; key: string; appId: string; label: string; modelId: string; region: string | null;
    priceInput: number; priceOutput: number; supportsImages: boolean; documentMode: "no" | "texto" | "visual";
    supportsTools: boolean; supportsTemperature: boolean; maxOutputTokens: number; enabled: boolean; notes: string | null;
    lastTestAt: string | null; lastTestOk: boolean | null; lastTestMessage: string | null; usedBy: string[];
};
type BuiltIn = {
    id: string; label: string; provider: string; generation: string; preview: boolean; available: boolean;
    pricing: { input: number; output: number }; supportsTemperature: boolean; tools: boolean; usedBy: string[];
};
type Step = { name: string; ok: boolean; detail: string; answer: string | null; ms: number; promptTokens: number; completionTokens: number; costUsd: number | null };
type Form = {
    id: string | null; key: string; keyTouched: boolean; label: string; modelId: string; region: string; priceInput: string; priceOutput: string;
    supportsImages: boolean; documentMode: "no" | "texto" | "visual"; supportsTools: boolean; supportsTemperature: boolean;
    maxOutputTokens: string; enabled: boolean; notes: string;
};

const EMPTY: Form = {
    id: null, key: "", keyTouched: false, label: "", modelId: "", region: "", priceInput: "", priceOutput: "",
    supportsImages: true, documentMode: "texto", supportsTools: false, supportsTemperature: true, maxOutputTokens: "8000", enabled: true, notes: "",
};
const DOC_LABEL = { no: "no acepta PDF", texto: "PDF: solo el texto", visual: "PDF: ve las páginas" } as const;

function keyFromLabel(label: string) {
    return label.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}
function toForm(r: BedrockRow): Form {
    return {
        id: r.id, key: r.key, keyTouched: true, label: r.label, modelId: r.modelId, region: r.region ?? "", priceInput: String(r.priceInput),
        priceOutput: String(r.priceOutput), supportsImages: r.supportsImages, documentMode: r.documentMode, supportsTools: r.supportsTools,
        supportsTemperature: r.supportsTemperature, maxOutputTokens: String(r.maxOutputTokens), enabled: r.enabled, notes: r.notes ?? "",
    };
}
async function api<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, { cache: "no-store", ...init });
    const body = await res.json().catch(() => null);
    if (!body?.success) throw new Error(body?.error ?? `Error ${res.status}`);
    return body as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const usd = (x: number) => `US$ ${x.toLocaleString("es-CL", { maximumFractionDigits: 3 })}`;

export function ModelsLab() {
    const [data, setData] = useState<{ hasKey: boolean; defaultRegion: string; models: BedrockRow[]; builtIn: BuiltIn[] } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [form, setForm] = useState<Form | null>(null);
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState<string | null>(null);
    const [steps, setSteps] = useState<{ id: string; steps: Step[] } | null>(null);
    const [message, setMessage] = useState<{ kind: "success" | "danger" | "warning"; text: string } | null>(null);

    async function load() {
        const d = await api<{ hasKey: boolean; defaultRegion: string; models: BedrockRow[]; builtIn: BuiltIn[] }>("/api/admin/bedrock-models");
        setData(d);
    }
    useEffect(() => {
        api<{ hasKey: boolean; defaultRegion: string; models: BedrockRow[]; builtIn: BuiltIn[] }>("/api/admin/bedrock-models")
            .then(setData)
            .catch((e: unknown) => setError(e instanceof Error ? e.message : "No se pudo cargar"));
    }, []);

    async function save() {
        if (!form) return;
        setSaving(true);
        setMessage(null);
        try {
            const body = {
                key: form.key, label: form.label, modelId: form.modelId, region: form.region, priceInput: form.priceInput, priceOutput: form.priceOutput,
                supportsImages: form.supportsImages, documentMode: form.documentMode, supportsTools: form.supportsTools,
                supportsTemperature: form.supportsTemperature, maxOutputTokens: form.maxOutputTokens === "" ? "" : Number(form.maxOutputTokens),
                enabled: form.enabled, notes: form.notes,
            };
            await api(form.id ? `/api/admin/bedrock-models/${form.id}` : "/api/admin/bedrock-models", json(form.id ? "PATCH" : "POST", body));
            await load();
            setMessage({ kind: "success", text: `«${form.label}» ${form.id ? "actualizado" : "agregado"}. Pruébalo antes de usarlo.` });
            setForm(null);
        } catch (e) {
            setMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo guardar" });
        } finally {
            setSaving(false);
        }
    }

    async function test(r: BedrockRow) {
        setTesting(r.id);
        setMessage(null);
        setSteps(null);
        try {
            const d = await api<{ ok: boolean; steps: Step[] }>(`/api/admin/bedrock-models/${r.id}/test`, { method: "POST" });
            setSteps({ id: r.id, steps: d.steps });
            await load();
        } catch (e) {
            setMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo probar" });
        } finally {
            setTesting(null);
        }
    }

    async function remove(r: BedrockRow) {
        if (!window.confirm(`¿Borrar «${r.label}»? Las corridas ya hechas con él se conservan, pero dejará de aparecer en los selectores.`)) return;
        try {
            await api(`/api/admin/bedrock-models/${r.id}`, { method: "DELETE" });
            await load();
            if (form?.id === r.id) setForm(null);
        } catch (e) {
            setMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo borrar" });
        }
    }

    if (error) return <div className="alert alert-danger">{error}</div>;
    if (!data) return <div className="text-secondary small d-flex align-items-center gap-2"><span className="spinner-border spinner-border-sm" role="status" /> Cargando…</div>;
    const set = (patch: Partial<Form>) => form && setForm({ ...form, ...patch });

    return (
        <div className="d-flex flex-column gap-3">
            {message && <div className={`alert alert-${message.kind} py-2 small mb-0`}>{message.text}</div>}

            {/* ── Conexión ─────────────────────────────────────────── */}
            <div className="card border-0 shadow-sm">
                <div className="card-body d-flex flex-column gap-2">
                    <h2 className="h6 fw-semibold mb-0 d-flex align-items-center gap-2"><KeyRound size={16} /> Conexión con Bedrock</h2>
                    <div className="small d-flex flex-wrap gap-3">
                        <span>Clave (<code>BEDROCK_API_KEY</code>): {data.hasKey ? <span className="text-success fw-medium">configurada</span> : <span className="text-danger fw-medium">falta</span>}</span>
                        <span>Región por defecto (<code>BEDROCK_REGION</code>): <strong>{data.defaultRegion}</strong></span>
                    </div>
                    <details>
                        <summary className="small fw-semibold">Cómo agregar un modelo (paso a paso)</summary>
                        <ol className="small mt-2 mb-0 ps-3 d-flex flex-column gap-1">
                            <li>En la consola de AWS, entra a <strong>Amazon Bedrock → Model access</strong> en la región que vas a usar y pide acceso al modelo. Algunos (los de Anthropic, por ejemplo) piden llenar un formulario de caso de uso.</li>
                            <li>En <strong>Bedrock → API keys</strong>, crea una clave de API y ponla en <code>BEDROCK_API_KEY</code> del <code>.env</code> (y en las variables de entorno de Vercel para producción). Si no usas {data.defaultRegion}, define también <code>BEDROCK_REGION</code>, o fija la región en cada modelo.</li>
                            <li>Copia el <strong>id del modelo</strong> desde el catálogo de Bedrock. Muchos modelos nuevos solo se pueden llamar con un <em>perfil de inferencia</em> (el id con prefijo <code>us.</code>, <code>eu.</code> o <code>global.</code>): si la prueba dice que el modelo no admite invocación directa («on-demand throughput isn’t supported»), usa ese id.</li>
                            <li>Agrégalo abajo con su precio (en la página de precios de Bedrock, US$ por millón de tokens) y lo que acepta. Si no estás seguro, pon «solo el texto» para el PDF: la prueba lo confirma.</li>
                            <li>Haz clic en <strong>Probar</strong>: hace hasta tres llamadas muy cortas (texto, una imagen y un PDF de muestra; unos pocos centavos de centavo) y deja el resultado.</li>
                            <li>Desde ahí el modelo aparece como «Amazon Bedrock» en el laboratorio de transcripción, en la corrección rápida (Grader y transcriptor) y en la tabla de ruteo de Configuración.</li>
                        </ol>
                    </details>
                    <div className="small text-secondary">
                        Datos de alumnos: antes de enviar exámenes reales, revisa las condiciones de uso de datos de AWS para la región y el modelo. La app no guarda nada en AWS: cada llamada queda solo en el registro de Ejecuciones.
                    </div>
                </div>
            </div>

            {/* ── Modelos de Bedrock ───────────────────────────────── */}
            <div className="card border-0 shadow-sm">
                <div className="card-body d-flex flex-column gap-3">
                    <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap">
                        <div>
                            <h2 className="h6 fw-semibold mb-1 d-flex align-items-center gap-2"><Cpu size={16} /> Modelos de Bedrock ({data.models.length})</h2>
                            <p className="small text-secondary mb-0">En la app cada uno se identifica como <code>bedrock:&lt;clave&gt;</code>.</p>
                        </div>
                        <button type="button" className="btn btn-primary btn-sm d-flex align-items-center gap-1" onClick={() => { setMessage(null); setForm({ ...EMPTY }); }}>
                            <Plus size={14} /> Agregar modelo
                        </button>
                    </div>

                    {data.models.length === 0 ? (
                        <p className="small text-secondary mb-0">Todavía no hay modelos de Bedrock. Agrega uno con el botón de arriba.</p>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-sm small align-middle mb-0" style={{ fontVariantNumeric: "tabular-nums" }}>
                                <thead>
                                    <tr className="text-secondary">
                                        <th>Modelo</th><th>Id en Bedrock</th><th>Región</th><th className="text-end">Precio (entrada / salida)</th>
                                        <th>Acepta</th><th className="text-end">Máx. salida</th><th>Última prueba</th><th>En la tabla de ruteo</th><th />
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.models.map((r) => (
                                        <tr key={r.id} className={r.enabled ? "" : "text-secondary"}>
                                            <td>
                                                <div className="fw-medium">{r.label}{!r.enabled && <span className="badge text-bg-secondary ms-1">deshabilitado</span>}</div>
                                                <div className="font-monospace text-secondary" style={{ fontSize: "0.72rem" }}>{r.appId}</div>
                                            </td>
                                            <td className="font-monospace" style={{ fontSize: "0.75rem", wordBreak: "break-all" }}>{r.modelId}</td>
                                            <td>{r.region ?? <span className="text-secondary">{data.defaultRegion}</span>}</td>
                                            <td className="text-end text-nowrap">{usd(r.priceInput)} / {usd(r.priceOutput)}</td>
                                            <td>
                                                <div className="d-flex flex-wrap gap-1">
                                                    <span className={`badge ${r.supportsImages ? "text-bg-info" : "text-bg-light border"}`}>{r.supportsImages ? "imágenes" : "sin imágenes"}</span>
                                                    <span className={`badge ${r.documentMode === "visual" ? "text-bg-info" : "text-bg-light border"}`}>{DOC_LABEL[r.documentMode]}</span>
                                                    {r.supportsTools && <span className="badge text-bg-info">herramientas</span>}
                                                    {!r.supportsTemperature && <span className="badge text-bg-light border">sin temperatura</span>}
                                                </div>
                                            </td>
                                            <td className="text-end">{r.maxOutputTokens.toLocaleString("es-CL")}</td>
                                            <td style={{ maxWidth: 260 }}>
                                                {r.lastTestAt === null ? <span className="text-secondary">sin probar</span> : (
                                                    <span className={r.lastTestOk ? "text-success" : "text-danger"} title={r.lastTestMessage ?? ""}>
                                                        {r.lastTestOk ? <CheckCircle2 size={13} /> : <XCircle size={13} />} {new Date(r.lastTestAt).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" })}
                                                        {!r.lastTestOk && r.lastTestMessage && <div className="small text-truncate">{r.lastTestMessage}</div>}
                                                    </span>
                                                )}
                                            </td>
                                            <td>{r.usedBy.length ? r.usedBy.join(", ") : <span className="text-secondary">—</span>}</td>
                                            <td className="text-end text-nowrap">
                                                <button type="button" className="btn btn-outline-primary btn-sm py-0 me-1 d-inline-flex align-items-center gap-1" disabled={!!testing || !r.enabled || !data.hasKey}
                                                    title={!data.hasKey ? "Falta BEDROCK_API_KEY" : "Hace hasta 3 llamadas muy cortas"} onClick={() => void test(r)}>
                                                    {testing === r.id ? <span className="spinner-border spinner-border-sm" role="status" /> : <Play size={12} />} Probar
                                                </button>
                                                <button type="button" className="btn btn-link btn-sm p-0 me-2" title="Editar" onClick={() => { setMessage(null); setForm(toForm(r)); }}><Pencil size={14} /></button>
                                                <button type="button" className="btn btn-link btn-sm p-0 text-danger" title="Borrar" onClick={() => void remove(r)}><Trash2 size={14} /></button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {steps && (
                        <div className="border rounded-3 p-2">
                            <div className="small fw-semibold mb-1">Resultado de la prueba de «{data.models.find((m) => m.id === steps.id)?.label}»</div>
                            <table className="table table-sm small mb-0">
                                <thead><tr className="text-secondary"><th>Prueba</th><th>Resultado</th><th>Respuesta del modelo</th><th className="text-end">Tokens</th><th className="text-end">Tiempo</th></tr></thead>
                                <tbody>
                                    {steps.steps.map((s) => (
                                        <tr key={s.name}>
                                            <td className="text-nowrap">{s.name === "texto" ? "Texto («responde OK»)" : s.name === "imagen" ? "Imagen (¿de qué color es?)" : "PDF (¿qué número aparece?)"}</td>
                                            <td className={s.ok ? "text-success" : "text-danger"}>{s.ok ? "bien" : s.detail}</td>
                                            <td className="font-monospace" style={{ fontSize: "0.75rem" }}>{s.answer ?? "—"}</td>
                                            <td className="text-end text-nowrap">{s.promptTokens} / {s.completionTokens}</td>
                                            <td className="text-end text-nowrap">{(s.ms / 1000).toFixed(1)} s</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            <div className="form-text">
                                El PDF de prueba tiene texto digital, así que pasa tanto en «solo el texto» como en «ve las páginas». Para saber si el modelo lee un escaneo, pruébalo en el laboratorio de transcripción con un examen real.
                            </div>
                        </div>
                    )}

                    {form && (
                        <div className="border rounded-3 p-3 d-flex flex-column gap-3">
                            <h3 className="h6 fw-semibold mb-0">{form.id ? `Editar «${form.label}»` : "Agregar un modelo de Bedrock"}</h3>
                            <div className="row g-3">
                                <div className="col-12 col-md-4">
                                    <label className="form-label small fw-medium mb-1" htmlFor="bm-label">Nombre</label>
                                    <input id="bm-label" className="form-control form-control-sm" maxLength={80} placeholder="p. ej. Amazon Nova Pro" value={form.label}
                                        onChange={(e) => set({ label: e.target.value, ...(form.id || form.keyTouched ? {} : { key: keyFromLabel(e.target.value) }) })} />
                                </div>
                                <div className="col-12 col-md-3">
                                    <label className="form-label small fw-medium mb-1" htmlFor="bm-key">Clave en la app</label>
                                    <input id="bm-key" className="form-control form-control-sm font-monospace" value={form.key} disabled={!!form.id} onChange={(e) => set({ key: e.target.value, keyTouched: true })} />
                                    <div className="form-text">{form.id ? "No se cambia: la usan las rutas y las corridas." : "Se arma sola desde el nombre."}</div>
                                </div>
                                <div className="col-12 col-md-5">
                                    <label className="form-label small fw-medium mb-1" htmlFor="bm-id">Id del modelo o perfil de inferencia</label>
                                    <input id="bm-id" className="form-control form-control-sm font-monospace" placeholder="p. ej. us.amazon.nova-pro-v1:0" value={form.modelId} onChange={(e) => set({ modelId: e.target.value })} />
                                    <div className="form-text">Tal cual aparece en la consola de Bedrock.</div>
                                </div>
                                <div className="col-6 col-md-2">
                                    <label className="form-label small fw-medium mb-1" htmlFor="bm-region">Región</label>
                                    <input id="bm-region" className="form-control form-control-sm" placeholder={data.defaultRegion} value={form.region} onChange={(e) => set({ region: e.target.value })} />
                                </div>
                                <div className="col-6 col-md-2">
                                    <label className="form-label small fw-medium mb-1" htmlFor="bm-pin">US$ / M entrada</label>
                                    <input id="bm-pin" className="form-control form-control-sm" inputMode="decimal" value={form.priceInput} onChange={(e) => set({ priceInput: e.target.value })} />
                                </div>
                                <div className="col-6 col-md-2">
                                    <label className="form-label small fw-medium mb-1" htmlFor="bm-pout">US$ / M salida</label>
                                    <input id="bm-pout" className="form-control form-control-sm" inputMode="decimal" value={form.priceOutput} onChange={(e) => set({ priceOutput: e.target.value })} />
                                </div>
                                <div className="col-6 col-md-2">
                                    <label className="form-label small fw-medium mb-1" htmlFor="bm-max">Máx. tokens de salida</label>
                                    <input id="bm-max" className="form-control form-control-sm" inputMode="numeric" value={form.maxOutputTokens} onChange={(e) => set({ maxOutputTokens: e.target.value })} />
                                </div>
                                <div className="col-12 col-md-4">
                                    <label className="form-label small fw-medium mb-1" htmlFor="bm-doc">PDF (pauta y examen)</label>
                                    <select id="bm-doc" className="form-select form-select-sm" value={form.documentMode} onChange={(e) => set({ documentMode: e.target.value as Form["documentMode"] })}>
                                        <option value="texto">Solo el texto: Bedrock extrae el texto del PDF</option>
                                        <option value="visual">Ve las páginas: puede leer un escaneo</option>
                                        <option value="no">No acepta PDF</option>
                                    </select>
                                </div>
                                <div className="col-12">
                                    <div className="form-text mt-0">
                                        <strong>Máx. tokens de salida:</strong> el límite del modelo (Bedrock rechaza pedir más); la app recorta lo que pida cada agente a este valor.{" "}
                                        <strong>PDF:</strong> en la mayoría de los modelos, Bedrock pasa solo el texto del PDF. Sirve para la pauta (es un documento digital), pero un examen escaneado no tiene texto: con «solo el texto», la app no deja corregir ni transcribir un escaneo con este modelo. Úsalo en dos pasos (Gemini transcribe y este modelo corrige), o sube el examen como imagen.
                                    </div>
                                </div>
                                <div className="col-12 d-flex flex-wrap gap-4">
                                    {([
                                        ["supportsImages", "Acepta imágenes"],
                                        ["supportsTools", "Acepta herramientas (tool use)"],
                                        ["supportsTemperature", "Acepta temperatura"],
                                        ["enabled", "Habilitado (aparece en los selectores)"],
                                    ] as const).map(([k, label]) => (
                                        <div key={k} className="form-check">
                                            <input id={`bm-${k}`} className="form-check-input" type="checkbox" checked={form[k]} onChange={(e) => set({ [k]: e.target.checked } as Partial<Form>)} />
                                            <label className="form-check-label small" htmlFor={`bm-${k}`}>{label}</label>
                                        </div>
                                    ))}
                                </div>
                                <div className="col-12">
                                    <div className="form-text mt-0">
                                        <strong>Herramientas:</strong> si el modelo las acepta en Converse, el Grader puede usar las de cálculo exacto (en dos pasos). Si las marcas y el modelo no las acepta, Bedrock responde con error 400 y la corrección falla con ese mensaje. El razonamiento extendido y el esfuerzo no se controlan en Bedrock: el modelo usa los suyos.
                                    </div>
                                </div>
                                <div className="col-12">
                                    <label className="form-label small fw-medium mb-1" htmlFor="bm-notes">Notas</label>
                                    <textarea id="bm-notes" className="form-control form-control-sm" rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
                                </div>
                            </div>
                            <div className="d-flex justify-content-end gap-2">
                                <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setForm(null)}>Cancelar</button>
                                <button type="button" className="btn btn-primary btn-sm d-flex align-items-center gap-1" disabled={saving || !form.label.trim() || !form.modelId.trim()} onClick={() => void save()}>
                                    {saving ? <span className="spinner-border spinner-border-sm" role="status" /> : <Save size={13} />} {form.id ? "Guardar cambios" : "Agregar"}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* ── Catálogo fijo ─────────────────────────────────────── */}
            <div className="card border-0 shadow-sm">
                <div className="card-body">
                    <details>
                        <summary className="h6 fw-semibold mb-0">Modelos fijos del catálogo ({data.builtIn.length}: Anthropic, OpenAI y Google)</summary>
                        <p className="small text-secondary mt-2">Estos están en <code>src/lib/models.ts</code> y se llaman directo al proveedor, no por Bedrock. Se listan para comparar precios y ver cuáles usa la tabla de ruteo.</p>
                        <div className="table-responsive">
                            <table className="table table-sm small align-middle mb-0" style={{ fontVariantNumeric: "tabular-nums" }}>
                                <thead>
                                    <tr className="text-secondary"><th>Modelo</th><th>Proveedor</th><th className="text-end">Precio (entrada / salida)</th><th>Clave</th><th>Herramientas</th><th>Temperatura</th><th>En la tabla de ruteo</th></tr>
                                </thead>
                                <tbody>
                                    {data.builtIn.map((m) => (
                                        <tr key={m.id} className={m.generation === "actual" ? "" : "text-secondary"}>
                                            <td><span className="fw-medium">{m.label}</span>{m.preview && <span className="badge text-bg-light border ms-1">preview</span>}{m.generation !== "actual" && <span className="badge text-bg-light border ms-1">anterior</span>}<div className="font-monospace text-secondary" style={{ fontSize: "0.72rem" }}>{m.id}</div></td>
                                            <td>{m.provider}</td>
                                            <td className="text-end text-nowrap">{usd(m.pricing.input)} / {usd(m.pricing.output)}</td>
                                            <td>{m.available ? <span className="text-success">sí</span> : <span className="text-danger">falta</span>}</td>
                                            <td>{m.tools ? "sí" : "no"}</td>
                                            <td>{m.supportsTemperature ? "sí" : "no"}</td>
                                            <td>{m.usedBy.length ? m.usedBy.join(", ") : <span className="text-secondary">—</span>}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </details>
                </div>
            </div>
        </div>
    );
}
