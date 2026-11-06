"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, BookOpen, Eye, FileText, RotateCcw, Save, Trash2 } from "lucide-react";
import { api, json } from "./client";

// 06-nov-2026: prompts configurables de la corrección rápida y explicación de
// cómo se corrige. Pensado para que otra persona entienda qué recibe cada
// modelo y pueda probar variantes sin tocar código:
//  - "Cómo funciona": el pipeline y el orden exacto de los bloques del mensaje.
//  - Prompt del Grader / de transcripción: editar, restaurar, guardar y cargar
//    de la biblioteca (tabla prompt_templates).
//  - Vista previa: el texto final, con las variables ya reemplazadas.

export type PromptDraft = {
    graderSystem: string;
    graderInstructions: string;
    transcribeSystem: string;
    transcribePrompt: string;
    transcribeModelOverride: string;
};
export type PromptDefaults = {
    graderSystem: string;
    graderInstructions: string;
    transcribeSystem: string;
    transcribePrompt: string;
    transcribeModel: string | null;
    closingText: string;
    transcriptionHeader: string;
    variables: Array<{ name: string; where: "system" | "instrucciones"; description: string }>;
};
export type PromptPreview = {
    twoStep: boolean;
    graderSystem: string;
    graderUser: string;
    withTools: boolean;
    transcribeSystem: string;
    transcribePrompt: string;
};
export type PromptSessionFields = {
    graderSystem: string | null;
    graderInstructions: string | null;
    transcribeSystem: string | null;
    transcribePrompt: string | null;
    transcribeModelOverride: string | null;
};
type RouteInfo = {
    subjectLabel: string; modelLabel: string; thinking: string; effort: string | null; temperature: number | null;
    twoStep: boolean; tools: boolean; transcribeModel: string | null;
};
type ModelOption = { id: string; label: string; provider: string; available: boolean };
type Template = { id: string; name: string; kind: "correccion" | "transcripcion"; system: string; prompt: string; notes: string | null; updatedAt: string };
type Kind = Template["kind"];

/** Borrador a partir de lo guardado (null = el de producción). */
export function toPromptDraft(s: PromptSessionFields, d: PromptDefaults): PromptDraft {
    return {
        graderSystem: s.graderSystem ?? d.graderSystem,
        graderInstructions: s.graderInstructions ?? d.graderInstructions,
        transcribeSystem: s.transcribeSystem ?? d.transcribeSystem,
        transcribePrompt: s.transcribePrompt ?? d.transcribePrompt,
        transcribeModelOverride: s.transcribeModelOverride ?? "",
    };
}

const FIELDS: Record<Kind, { system: "graderSystem" | "transcribeSystem"; prompt: "graderInstructions" | "transcribePrompt" }> = {
    correccion: { system: "graderSystem", prompt: "graderInstructions" },
    transcripcion: { system: "transcribeSystem", prompt: "transcribePrompt" },
};

const same = (a: string, b: string) => a.trim() === b.trim();
const mono = { fontSize: "0.78rem", lineHeight: 1.45 } as const;

type Props = {
    draft: PromptDraft;
    setDraft: (d: PromptDraft) => void;
    saved: PromptDraft;
    defaults: PromptDefaults;
    preview: PromptPreview | null;
    route: RouteInfo | null;
    models: ModelOption[];
    busy: boolean;
    onSave: (body: Record<string, unknown>, okText: string) => Promise<void>;
};

export function PromptConfig({ draft, setDraft, saved, defaults, preview, route, models, busy, onSave }: Props) {
    const [tab, setTab] = useState<"como" | Kind | "preview">("como");
    const [templates, setTemplates] = useState<Template[]>([]);
    const [loaded, setLoaded] = useState<Record<Kind, string | null>>({ correccion: null, transcripcion: null });
    const [newName, setNewName] = useState("");
    const [libMessage, setLibMessage] = useState<{ kind: "success" | "danger"; text: string } | null>(null);
    const instructionsRef = useRef<HTMLTextAreaElement>(null);
    const systemRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        api<{ templates: Template[] }>("/api/admin/prompt-templates")
            .then((d) => setTemplates(d.templates))
            .catch(() => setTemplates([]));
    }, []);

    async function reloadTemplates() {
        const d = await api<{ templates: Template[] }>("/api/admin/prompt-templates");
        setTemplates(d.templates);
        return d.templates;
    }

    const twoStep = route?.twoStep ?? false;

    // ── Biblioteca ───────────────────────────────────────────────────────
    async function saveToLibrary(kind: Kind, overwriteId: string | null) {
        const f = FIELDS[kind];
        const existing = overwriteId ? templates.find((t) => t.id === overwriteId) : null;
        const name = existing?.name ?? newName.trim();
        if (!name) {
            setLibMessage({ kind: "danger", text: "Ponle un nombre al prompt antes de guardarlo." });
            return;
        }
        try {
            const body = { name, kind, system: draft[f.system], prompt: draft[f.prompt], notes: existing?.notes ?? null };
            const r = overwriteId
                ? await api<{ template: Template }>(`/api/admin/prompt-templates/${overwriteId}`, json("PATCH", body))
                : await api<{ template: Template }>("/api/admin/prompt-templates", json("POST", body));
            await reloadTemplates();
            setLoaded({ ...loaded, [kind]: r.template.id });
            setNewName("");
            setLibMessage({ kind: "success", text: overwriteId ? `Se actualizó «${name}» en la biblioteca.` : `Se guardó «${name}» en la biblioteca.` });
        } catch (e) {
            setLibMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo guardar" });
        }
    }

    async function deleteTemplate(kind: Kind, id: string) {
        const t = templates.find((x) => x.id === id);
        if (!t || !window.confirm(`¿Borrar «${t.name}» de la biblioteca? Las sesiones que ya lo usan no cambian.`)) return;
        await api(`/api/admin/prompt-templates/${id}`, { method: "DELETE" }).catch(() => null);
        await reloadTemplates();
        setLoaded({ ...loaded, [kind]: null });
    }

    function loadTemplate(kind: Kind, id: string) {
        const f = FIELDS[kind];
        if (id === "__default") {
            setDraft({ ...draft, [f.system]: defaults[f.system], [f.prompt]: defaults[f.prompt] });
            setLoaded({ ...loaded, [kind]: null });
            return;
        }
        const t = templates.find((x) => x.id === id);
        if (!t) return;
        setDraft({ ...draft, [f.system]: t.system || defaults[f.system], [f.prompt]: t.prompt || defaults[f.prompt] });
        setLoaded({ ...loaded, [kind]: id });
        setLibMessage(null);
    }

    function insertVariable(name: string, target: "system" | "instrucciones") {
        const field = target === "system" ? "graderSystem" : "graderInstructions";
        const el = target === "system" ? systemRef.current : instructionsRef.current;
        const text = draft[field];
        const token = `{{${name}}}`;
        const start = el?.selectionStart ?? text.length;
        const end = el?.selectionEnd ?? text.length;
        setDraft({ ...draft, [field]: text.slice(0, start) + token + text.slice(end) });
        requestAnimationFrame(() => {
            el?.focus();
            el?.setSelectionRange(start + token.length, start + token.length);
        });
    }

    // ── Editor de un par system + prompt ─────────────────────────────────
    function editor(kind: Kind) {
        const f = FIELDS[kind];
        const isDefault = same(draft[f.system], defaults[f.system]) && same(draft[f.prompt], defaults[f.prompt])
            && (kind === "correccion" || draft.transcribeModelOverride === "");
        const dirty = !same(draft[f.system], saved[f.system]) || !same(draft[f.prompt], saved[f.prompt])
            || (kind === "transcripcion" && draft.transcribeModelOverride !== saved.transcribeModelOverride);
        const ofKind = templates.filter((t) => t.kind === kind);
        const loadedT = ofKind.find((t) => t.id === loaded[kind]) ?? null;
        const missing = kind === "correccion"
            ? ["formato_json", "como_llega_el_examen"].filter((v) => !draft.graderInstructions.includes(`{{${v}}}`))
            : [];
        const noGuidance = kind === "correccion" && !draft.graderSystem.includes("{{guia_asignatura}}");
        const saveBody = kind === "correccion"
            ? { graderSystem: draft.graderSystem, graderInstructions: draft.graderInstructions }
            : { transcribeSystem: draft.transcribeSystem, transcribePrompt: draft.transcribePrompt, transcribeModelOverride: draft.transcribeModelOverride || null };

        return (
            <div className="d-flex flex-column gap-3">
                <p className="small text-secondary mb-0">
                    {kind === "correccion"
                        ? <>El <strong>Grader</strong> recibe dos textos: el <em>system prompt</em> (su rol, fijo para toda la sesión) y las <em>instrucciones</em>, que van dentro del mensaje junto a la pauta y el examen. Las partes entre <code>{"{{ }}"}</code> son variables: la app las reemplaza en cada corrección (lista abajo). La respuesta tiene que ser el JSON de <code>{"{{formato_json}}"}</code>; si lo cambias, la app no podrá leer los puntajes.</>
                        : <>El <strong>Agente de Ingesta</strong> solo actúa en dos pasos: recibe el PDF del examen y este prompt, y devuelve el texto que escribió el alumno, sin corregir. Corre con temperatura 0, resolución de imagen alta y razonamiento mínimo. La app borra después los RUT y las líneas «Nombre:» que haya copiado. Si cambias el prompt, marca «Transcribir de nuevo» al corregir: si no, se reutiliza la transcripción guardada.</>}
                </p>

                {/* Biblioteca */}
                <div className="border rounded-3 p-2 d-flex flex-column gap-2">
                    <div className="d-flex align-items-center gap-2 flex-wrap small">
                        <BookOpen size={14} className="text-secondary" />
                        <span className="fw-medium">Biblioteca de prompts</span>
                        <select className="form-select form-select-sm w-auto" style={{ minWidth: 240 }} value={loaded[kind] ?? ""} aria-label="Cargar un prompt guardado"
                            onChange={(e) => e.target.value && loadTemplate(kind, e.target.value)}>
                            <option value="">Cargar un prompt guardado…</option>
                            <option value="__default">Prompt de producción (por defecto)</option>
                            {ofKind.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                        {loadedT && (
                            <>
                                <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => void saveToLibrary(kind, loadedT.id)}>Actualizar «{loadedT.name}»</button>
                                <button type="button" className="btn btn-link btn-sm text-danger p-0" title="Borrar de la biblioteca" onClick={() => void deleteTemplate(kind, loadedT.id)}><Trash2 size={13} /></button>
                            </>
                        )}
                    </div>
                    <div className="d-flex align-items-center gap-2 flex-wrap small">
                        <input className="form-control form-control-sm" style={{ maxWidth: 320 }} placeholder="Nombre para guardar el texto actual (p. ej. «Grader estricto v2»)" value={newName} onChange={(e) => setNewName(e.target.value)} />
                        <button type="button" className="btn btn-outline-primary btn-sm d-flex align-items-center gap-1" disabled={!newName.trim()} onClick={() => void saveToLibrary(kind, null)}>
                            <Save size={13} /> Guardar en la biblioteca
                        </button>
                        <span className="text-secondary">La biblioteca es compartida entre sesiones; guardar ahí no cambia esta sesión.</span>
                    </div>
                    {libMessage && <div className={`small text-${libMessage.kind}`}>{libMessage.text}</div>}
                </div>

                {kind === "transcripcion" && (
                    <div className="d-flex align-items-center gap-2 flex-wrap small">
                        <label className="fw-medium" htmlFor="qg-tmodel">Modelo transcriptor</label>
                        <select id="qg-tmodel" className="form-select form-select-sm w-auto" style={{ minWidth: 260 }} value={draft.transcribeModelOverride}
                            onChange={(e) => setDraft({ ...draft, transcribeModelOverride: e.target.value })}>
                            <option value="">El de producción ({defaults.transcribeModel ?? "no disponible"})</option>
                            {models.map((m) => <option key={m.id} value={m.id} disabled={!m.available}>{m.label} ({m.provider}){m.available ? "" : " · sin clave"}</option>)}
                        </select>
                        <span className="text-secondary">Los parámetros (temperatura 0, resolución alta) solo se aplican en los modelos que los aceptan.</span>
                    </div>
                )}

                <div>
                    <div className="d-flex justify-content-between align-items-end mb-1">
                        <label className="form-label small fw-medium mb-0" htmlFor={`qg-${kind}-system`}>System prompt</label>
                        <span className="small text-secondary">{draft[f.system].length.toLocaleString("es-CL")} caracteres</span>
                    </div>
                    <textarea id={`qg-${kind}-system`} ref={kind === "correccion" ? systemRef : undefined} className="form-control font-monospace" rows={kind === "correccion" ? 5 : 3} style={mono}
                        value={draft[f.system]} onChange={(e) => setDraft({ ...draft, [f.system]: e.target.value })} />
                    {noGuidance && <div className="form-text text-warning-emphasis">Sin <code>{"{{guia_asignatura}}"}</code>, el Grader no recibe la guía de corrección de la asignatura (tabla de ruteo).</div>}
                </div>
                <div>
                    <div className="d-flex justify-content-between align-items-end mb-1">
                        <label className="form-label small fw-medium mb-0" htmlFor={`qg-${kind}-prompt`}>{kind === "correccion" ? "Instrucciones (plantilla)" : "Prompt de transcripción"}</label>
                        <span className="small text-secondary">{draft[f.prompt].length.toLocaleString("es-CL")} caracteres</span>
                    </div>
                    <textarea id={`qg-${kind}-prompt`} ref={kind === "correccion" ? instructionsRef : undefined} className="form-control font-monospace" rows={kind === "correccion" ? 20 : 16} style={mono}
                        value={draft[f.prompt]} onChange={(e) => setDraft({ ...draft, [f.prompt]: e.target.value })} />
                    {missing.length > 0 && (
                        <div className="form-text text-danger">
                            Falta {missing.map((v) => <code key={v} className="me-1">{`{{${v}}}`}</code>)}: {missing.includes("formato_json") ? "sin el formato JSON la app no puede leer la corrección" : "el modelo no sabrá si el examen viene como archivo o como transcripción"}.
                        </div>
                    )}
                </div>

                {kind === "correccion" && (
                    <details>
                        <summary className="small fw-semibold">Variables disponibles (clic para insertar donde está el cursor)</summary>
                        <div className="table-responsive mt-2">
                            <table className="table table-sm small align-middle mb-0">
                                <thead><tr className="text-secondary"><th>Variable</th><th>Dónde</th><th>Qué contiene</th></tr></thead>
                                <tbody>
                                    {defaults.variables.map((v) => (
                                        <tr key={v.name}>
                                            <td className="text-nowrap">
                                                <button type="button" className="btn btn-link btn-sm p-0 font-monospace" onClick={() => insertVariable(v.name, v.where)}>{`{{${v.name}}}`}</button>
                                            </td>
                                            <td className="text-secondary text-nowrap">{v.where === "system" ? "system" : "instrucciones"}</td>
                                            <td>{v.description}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </details>
                )}

                <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap">
                    <span className={`badge ${isDefault ? "text-bg-secondary" : "text-bg-warning"}`}>{isDefault ? "Igual al de producción" : "Modificado respecto a producción"}</span>
                    <div className="d-flex gap-2">
                        {!isDefault && (
                            <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1"
                                onClick={() => setDraft({ ...draft, [f.system]: defaults[f.system], [f.prompt]: defaults[f.prompt], ...(kind === "transcripcion" ? { transcribeModelOverride: "" } : {}) })}>
                                <RotateCcw size={13} /> Volver al de producción
                            </button>
                        )}
                        {dirty && (
                            <>
                                <button type="button" className="btn btn-outline-secondary btn-sm"
                                    onClick={() => setDraft({ ...draft, [f.system]: saved[f.system], [f.prompt]: saved[f.prompt], ...(kind === "transcripcion" ? { transcribeModelOverride: saved.transcribeModelOverride } : {}) })}>
                                    Descartar
                                </button>
                                <button type="button" className="btn btn-primary btn-sm d-flex align-items-center gap-1" disabled={busy || missing.includes("formato_json")}
                                    onClick={() => void onSave(saveBody, kind === "correccion" ? "Prompt del Grader guardado en la sesión." : "Prompt de transcripción guardado en la sesión.")}>
                                    <Save size={13} /> Usar en esta sesión
                                </button>
                            </>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    // ── Cómo funciona ─────────────────────────────────────────────────────
    const step = (title: string, body: React.ReactNode, active = true) => (
        <div className={`border rounded-3 p-2 small flex-fill ${active ? "bg-body" : "bg-light text-secondary"}`} style={{ minWidth: 170, maxWidth: 260, opacity: active ? 1 : 0.7 }}>
            <div className="fw-semibold mb-1">{title}</div>
            <div>{body}</div>
        </div>
    );
    const arrow = <ArrowRight size={16} className="text-secondary flex-shrink-0 align-self-center d-none d-md-block" />;
    const block = (n: number, kind: "texto" | "archivo", title: string, detail: string, note?: string) => (
        <li className="d-flex gap-2 align-items-start">
            <span className="badge rounded-pill text-bg-light border flex-shrink-0" style={{ width: 24 }}>{n}</span>
            <span className={`badge flex-shrink-0 ${kind === "archivo" ? "text-bg-info" : "text-bg-secondary"}`} style={{ width: 58 }}>{kind}</span>
            <span><span className="fw-medium">{title}</span> <span className="text-secondary">— {detail}</span>{note && <span className="d-block text-secondary fst-italic">{note}</span>}</span>
        </li>
    );
    const messageOrder = (two: boolean) => (
        <div className={`border rounded-3 p-2 flex-fill ${two === twoStep ? "border-primary" : ""}`} style={{ minWidth: 280 }}>
            <div className="small fw-semibold mb-2 d-flex align-items-center gap-2">
                {two ? "Dos pasos" : "Un paso"} {two === twoStep && <span className="badge text-bg-primary">la que usa esta sesión</span>}
            </div>
            <ol className="list-unstyled small d-flex flex-column gap-1 mb-0">
                {block(0, "texto", "System prompt", "el rol del corrector + la guía de la asignatura")}
                {block(1, "archivo", "Pauta", "el PDF o la imagen de la pauta, tal cual (sin OCR)")}
                {block(2, "texto", "Instrucciones", "la plantilla con las variables reemplazadas + las instrucciones adicionales", "Hasta aquí todo es igual para cada examen: el proveedor lo guarda en caché y se cobra más barato desde el segundo examen.")}
                {two
                    ? block(3, "texto", "Transcripción del examen", `«${defaults.transcriptionHeader}» + el texto que devolvió el Agente de Ingesta`)
                    : block(3, "archivo", "Examen", "el PDF escaneado del alumno; el Grader lee la letra a mano directamente")}
                {block(4, "texto", "Cierre", `«${defaults.closingText}»`)}
            </ol>
        </div>
    );

    const howItWorks = (
        <div className="d-flex flex-column gap-3">
            <div className="d-flex flex-column flex-md-row gap-2 align-items-stretch flex-wrap">
                {step("1 · Agente de pauta", <>Lee la pauta <strong>una vez</strong>, al crear la sesión: propone las preguntas con su puntaje y la asignatura. Puedes editar ambas.</>)}
                {arrow}
                {step("2 · Router", <>Sin IA: según la asignatura toma de la tabla de ruteo el modelo, la temperatura, el razonamiento, la guía y si se usa uno o dos pasos. Esta sesión: <strong>{route ? `${route.subjectLabel}, ${route.modelLabel}` : "—"}</strong>.</>)}
                {arrow}
                {step("3 · Ingesta (solo en dos pasos)", twoStep ? <>El modelo transcriptor (<strong>{route?.transcribeModel ?? "—"}</strong>) copia el examen a texto. La transcripción se guarda y se reutiliza.</> : <>Desactivada: el Grader lee el PDF del examen directamente.</>, twoStep)}
                {arrow}
                {step("4 · Grader", <>Corrige con la pauta adjunta y devuelve JSON: puntaje por pregunta, razonamiento, retroalimentación y confianza.</>)}
                {arrow}
                {step("5 · Nota", <>La app suma los puntajes por pregunta y los pasa a la escala 1,0–7,0 con el % de aprobación de la sesión. No la calcula el modelo.</>)}
            </div>

            <div className="small">
                <div className="fw-semibold mb-1">¿Uno o dos pasos?</div>
                <p className="mb-1">
                    <strong>Un paso:</strong> el Grader recibe el PDF del examen y tiene que leer la letra a mano y corregir en la misma llamada. Es más barato y simple, pero si lee mal un número, el error queda escondido dentro de la corrección.
                </p>
                <p className="mb-1">
                    <strong>Dos pasos:</strong> primero el Agente de Ingesta transcribe el examen a texto (sin corregir) y después el Grader corrige sobre ese texto, con la pauta todavía como archivo. Así la lectura queda separada de la evaluación: puedes revisar la transcripción en la pestaña «Transcripción» del examen, corregirla a mano y volver a corregir sin pagar otra lectura. En el benchmark de octubre, la variación del total entre corridas bajó de 1,18 a 0,78 pts.
                </p>
                <p className="mb-0">
                    <strong>Herramientas de cálculo</strong> (comparar matrices, verificar productos, aplicar operaciones de fila): el Grader las puede llamar para comprobar resultados numéricos antes de puntuar. Solo funcionan en dos pasos, porque necesitan los números como texto, y hoy solo con modelos Gemini.
                </p>
            </div>

            <div>
                <div className="small fw-semibold mb-2 d-flex align-items-center gap-2"><FileText size={14} /> Qué recibe el Grader, en orden</div>
                <div className="d-flex flex-column flex-lg-row gap-2">{messageOrder(false)}{messageOrder(true)}</div>
                <div className="form-text">
                    Los bloques 1 a 4 van en un solo mensaje de usuario. El modelo, la temperatura y el razonamiento se configuran en «Ruta y configuración»; los textos de los bloques 0 y 2, en la pestaña «Prompt del Grader». La pestaña «Vista previa exacta» muestra el texto final.
                </div>
            </div>

            <div className="small">
                <div className="fw-semibold mb-1">De dónde sale cada ajuste</div>
                <ul className="mb-0 ps-3">
                    <li><strong>Modelo, temperatura, razonamiento, guía, dos pasos y herramientas:</strong> de la tabla de ruteo de la asignatura (se edita en <a href="/configuracion">Configuración → Tabla de ruteo</a> y cambia producción), salvo lo que cambies en «Ruta y configuración».</li>
                    <li><strong>Temperatura:</strong> 0 = más determinista (la misma entrada da casi la misma corrección); valores altos = más variación. Algunos modelos no la aceptan y la app la omite.</li>
                    <li><strong>Prompts:</strong> los de producción, salvo que guardes uno propio para esta sesión. Cambiar un prompt acá no toca las evaluaciones reales.</li>
                    <li><strong>Preguntas:</strong> el Grader recibe solo el código y el puntaje máximo de cada una (la pauta completa ya va adjunta). Para mandarle también el enunciado y la respuesta de referencia, usa <code>{"{{preguntas_detalle}}"}</code> en lugar de <code>{"{{lista_preguntas}}"}</code>.</li>
                </ul>
            </div>
        </div>
    );

    // ── Vista previa ──────────────────────────────────────────────────────
    const dirtyAny = JSON.stringify(draft) !== JSON.stringify(saved);
    const pre = (text: string, maxHeight = 360) => (
        <pre className="bg-light border rounded-2 p-2 mb-0 text-body" style={{ ...mono, whiteSpace: "pre-wrap", maxHeight, overflow: "auto" }}>{text}</pre>
    );
    const previewView = !preview ? <p className="small text-secondary mb-0">No hay vista previa: revisa la ruta (falta asignatura o modelo).</p> : (
        <div className="d-flex flex-column gap-3">
            <p className="small text-secondary mb-0">
                Lo que se enviará con la configuración <strong>guardada</strong> de la sesión, sin llamar a ningún modelo.{dirtyAny && <span className="text-warning-emphasis"> Tienes cambios sin guardar: no aparecen acá hasta que los uses en la sesión.</span>} El texto del examen depende de cada alumno, por eso aparece como marcador.
            </p>
            {preview.twoStep && (
                <div className="d-flex flex-column gap-2">
                    <div className="small fw-semibold">Paso 1 · Agente de Ingesta</div>
                    <div className="small text-secondary">System prompt</div>
                    {pre(preview.transcribeSystem, 160)}
                    <div className="small text-secondary">Mensaje: [archivo: PDF del examen] + este texto</div>
                    {pre(preview.transcribePrompt)}
                    <ArrowDown size={16} className="text-secondary align-self-center" />
                </div>
            )}
            <div className="d-flex flex-column gap-2">
                <div className="small fw-semibold">{preview.twoStep ? "Paso 2 · " : ""}Grader{preview.withTools ? " (con herramientas de cálculo)" : ""}</div>
                <div className="small text-secondary">0 · System prompt</div>
                {pre(preview.graderSystem, 220)}
                <div className="small text-secondary">1 · [archivo: pauta]</div>
                <div className="small text-secondary">2 · Instrucciones</div>
                {pre(preview.graderUser, 520)}
                <div className="small text-secondary">3 · {preview.twoStep ? `${defaults.transcriptionHeader} + (la transcripción del examen)` : "[archivo: PDF del examen]"}</div>
                <div className="small text-secondary">4 · Cierre</div>
                {pre(defaults.closingText, 80)}
            </div>
        </div>
    );

    const modifiedGrader = !same(saved.graderSystem, defaults.graderSystem) || !same(saved.graderInstructions, defaults.graderInstructions);
    const modifiedTranscribe = !same(saved.transcribeSystem, defaults.transcribeSystem) || !same(saved.transcribePrompt, defaults.transcribePrompt) || saved.transcribeModelOverride !== "";
    const tabs: Array<[typeof tab, string, boolean]> = [
        ["como", "Cómo funciona", false],
        ["correccion", "Prompt del Grader", modifiedGrader],
        ["transcripcion", "Prompt de transcripción", modifiedTranscribe],
        ["preview", "Vista previa exacta", false],
    ];

    return (
        <div className="card border-0 shadow-sm">
            <div className="card-body d-flex flex-column gap-3">
                <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap">
                    <div>
                        <h2 className="h6 fw-semibold mb-1 d-flex align-items-center gap-2"><Eye size={16} /> Prompts y cómo se corrige</h2>
                        <p className="small text-secondary mb-0">Qué recibe cada modelo, en qué orden, y los textos que puedes cambiar para esta sesión.</p>
                    </div>
                    <ul className="nav nav-pills small">
                        {tabs.map(([key, label, modified]) => (
                            <li key={key} className="nav-item">
                                <button type="button" className={`nav-link py-1 px-2 ${tab === key ? "active" : ""}`} onClick={() => setTab(key)}>
                                    {label}{modified && <span className="badge text-bg-warning ms-1">propio</span>}
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
                {tab === "como" && howItWorks}
                {tab === "correccion" && editor("correccion")}
                {tab === "transcripcion" && editor("transcripcion")}
                {tab === "preview" && previewView}
            </div>
        </div>
    );
}
