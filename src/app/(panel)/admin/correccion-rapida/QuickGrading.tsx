"use client";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink, FileUp, Play, Plus, RefreshCw, Save, Trash2, Zap } from "lucide-react";
import { Help } from "@/components/MetricHelp";
import { api, json } from "./client";
import { PromptConfig, toPromptDraft, type PromptDefaults, type PromptDraft, type PromptPreview, type PromptSessionFields } from "./PromptConfig";

// 06-nov-2026: corrección rápida. Una sesión = una pauta (leída por el Agente de
// pauta) + exámenes subidos acá. Cada examen se corrige con la ruta del Router
// y los ajustes de la sesión; cada corrección queda guardada como una corrida,
// con los tokens y el costo de la Ingesta y del Grader por separado.

type Subject = { subject: string; label: string; model: string; twoStep: boolean; tools: boolean };
type ModelOption = { id: string; label: string; provider: string; available: boolean };
type SessionRow = {
    id: string; title: string; pautaName: string; subject: string | null; createdAt: string;
    files: number; runs: number; failed: number; promptTokens: number; completionTokens: number; costUsd: number;
};
type Criterion = { id: string; name: string; maxScore: number; description: string | null; referenceAnswer: string | null };
type QuestionScore = { name: string; maxScore: number; score: number | null; comment: string };
type Run = {
    id: string; status: string; errorMessage: string | null; totalScore: number | null; maxScore: number | null; grade: number | null;
    confidence: number | null; totalSource: string | null; generalFeedback: string | null; reasoning: string | null;
    questionScores: QuestionScore[]; subject: string | null; model: string | null; thinkingMode: string | null; effort: string | null;
    temperature: number | null; twoStep: boolean; tools: boolean; routingReasoning: string | null; transcriptionMode: string | null;
    ingestaFallback: string | null; transcribeModel: string | null; transcribePromptTokens: number; transcribeCompletionTokens: number;
    gradePromptTokens: number; gradeCompletionTokens: number; costUsd: number | null; seconds: number; createdAt: string;
    systemPromptUsed: string | null; userPromptUsed: string | null; graderPromptLabel: string | null; transcribePromptLabel: string | null;
};
type QFile = {
    id: string; name: string; fileUrl: string; sizeBytes: number | null; transcription: string | null;
    transcriptionModel: string | null; transcribedAt: string | null; runs: Run[];
};
type Session = {
    id: string; title: string; pautaName: string; pautaFileUrl: string; criteria: Criterion[]; maxScore: number;
    subject: string | null; subjectSource: string | null; subjectReason: string | null; pautaModel: string | null; pautaModelLabel: string | null;
    pautaError: string | null; pautaPromptTokens: number; pautaCompletionTokens: number; pautaCostUsd: number | null;
    modelOverride: string | null; temperatureOverride: number | null; twoStep: boolean | null; tools: boolean | null;
    passingPct: number; extraContext: string | null; files: QFile[];
} & PromptSessionFields;
type SessionResponse = { session: Session; route: Route | null; routeError: string | null; preview: PromptPreview | null; defaults: PromptDefaults };
type Route = {
    subjectLabel: string; model: string; modelLabel: string; thinking: string; effort: string | null; temperature: number | null;
    twoStep: boolean; tools: boolean; reasoning: string; transcribeModel: string | null;
};
type Config = { modelOverride: string; temperatureOverride: string; twoStep: string; tools: string; passingPct: string; extraContext: string };

const tok = (n: number) => n.toLocaleString("es-CL");
const usd = (x: number | null | undefined) => (x === null || x === undefined ? "—" : `US$ ${x.toFixed(4)}`);
const num = (x: number | null | undefined, d = 1) => (x === null || x === undefined ? "—" : x.toLocaleString("es-CL", { maximumFractionDigits: d }));
const runIn = (r: Run) => r.transcribePromptTokens + r.gradePromptTokens;
const runOut = (r: Run) => r.transcribeCompletionTokens + r.gradeCompletionTokens;
const triState = (v: boolean | null) => (v === null ? "" : v ? "si" : "no");
const fromTri = (v: string) => (v === "" ? null : v === "si");


/** Sube un archivo a un endpoint de la corrección rápida: directo a S3 o, si no se puede, por el servidor. */
async function uploadTo<T>(endpoint: string, file: File, fields: Record<string, string> = {}): Promise<T> {
    const presign = await api<{ mode: string; uploadUrl?: string; fileUrl?: string; contentType?: string }>(
        endpoint, json("POST", { action: "presign", fileName: file.name, size: file.size }),
    );
    if (presign.mode === "direct" && presign.uploadUrl && presign.fileUrl) {
        const put = await fetch(presign.uploadUrl, { method: "PUT", headers: { "Content-Type": presign.contentType ?? file.type }, body: file }).catch(() => null);
        if (put?.ok) return api<T>(endpoint, json("POST", { action: "register", fileUrl: presign.fileUrl, name: file.name, size: file.size, ...fields }));
    }
    const form = new FormData();
    form.append("file", file);
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    return api<T>(endpoint, { method: "POST", body: form });
}

function toConfig(s: Session): Config {
    return {
        modelOverride: s.modelOverride ?? "",
        temperatureOverride: s.temperatureOverride === null ? "" : String(s.temperatureOverride),
        twoStep: triState(s.twoStep),
        tools: triState(s.tools),
        passingPct: String(s.passingPct),
        extraContext: s.extraContext ?? "",
    };
}

export function QuickGrading() {
    const [sessions, setSessions] = useState<SessionRow[] | null>(null);
    const [subjects, setSubjects] = useState<Subject[]>([]);
    const [models, setModels] = useState<ModelOption[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [message, setMessage] = useState<{ kind: "danger" | "success" | "warning"; text: string } | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [session, setSession] = useState<Session | null>(null);
    const [route, setRoute] = useState<Route | null>(null);
    const [routeError, setRouteError] = useState<string | null>(null);
    const [criteria, setCriteria] = useState<Criterion[]>([]);
    const [config, setConfig] = useState<Config | null>(null);
    const [defaults, setDefaults] = useState<PromptDefaults | null>(null);
    const [preview, setPreview] = useState<PromptPreview | null>(null);
    const [prompts, setPrompts] = useState<PromptDraft | null>(null);
    const [openRows, setOpenRows] = useState<Set<number>>(new Set());
    const [newTitle, setNewTitle] = useState("");
    const [creating, setCreating] = useState(false);
    const [readingPauta, setReadingPauta] = useState(false);
    const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
    const [grading, setGrading] = useState<{ done: number; total: number; current: string } | null>(null);
    const [retranscribe, setRetranscribe] = useState(false);
    const [viewFileId, setViewFileId] = useState<string | null>(null);
    const [viewRunId, setViewRunId] = useState<string | null>(null);
    const [tab, setTab] = useState<"resultado" | "transcripcion" | "historial">("resultado");
    const [transcriptDraft, setTranscriptDraft] = useState<string | null>(null);
    const pautaInput = useRef<HTMLInputElement>(null);
    const examsInput = useRef<HTMLInputElement>(null);

    const loadList = useCallback(async () => {
        const d = await api<{ sessions: SessionRow[]; subjects: Subject[]; models: ModelOption[] }>("/api/admin/quick-grading");
        setSessions(d.sessions);
        setSubjects(d.subjects);
        setModels(d.models);
        return d.sessions;
    }, []);

    const loadSession = useCallback(async (id: string, resetEdits = true) => {
        const d = await api<SessionResponse>(`/api/admin/quick-grading/${id}`);
        setSession(d.session);
        setRoute(d.route);
        setRouteError(d.routeError);
        setPreview(d.preview);
        setDefaults(d.defaults);
        if (resetEdits) {
            setCriteria(d.session.criteria);
            setConfig(toConfig(d.session));
            setPrompts(toPromptDraft(d.session, d.defaults));
        }
        return d;
    }, []);

    useEffect(() => {
        api<{ sessions: SessionRow[]; subjects: Subject[]; models: ModelOption[] }>("/api/admin/quick-grading")
            .then((d) => {
                setSessions(d.sessions);
                setSubjects(d.subjects);
                setModels(d.models);
                if (d.sessions[0]) setSelectedId(d.sessions[0].id);
            })
            .catch((e: unknown) => setError(e instanceof Error ? e.message : "No se pudo cargar"));
    }, []);

    useEffect(() => {
        if (!selectedId) return;
        let alive = true;
        api<SessionResponse>(`/api/admin/quick-grading/${selectedId}`)
            .then((d) => {
                if (!alive) return;
                setSession(d.session);
                setRoute(d.route);
                setRouteError(d.routeError);
                setPreview(d.preview);
                setDefaults(d.defaults);
                setCriteria(d.session.criteria);
                setConfig(toConfig(d.session));
                setPrompts(toPromptDraft(d.session, d.defaults));
                setOpenRows(new Set());
                setViewFileId(d.session.files[0]?.id ?? null);
                setViewRunId(null);
                setTranscriptDraft(null);
            })
            .catch((e: unknown) => setMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo cargar la sesión" }));
        return () => { alive = false; };
    }, [selectedId]);

    if (error) return <div className="alert alert-danger">{error}</div>;
    if (!sessions) return <div className="text-secondary small d-flex align-items-center gap-2"><span className="spinner-border spinner-border-sm" role="status" /> Cargando…</div>;

    const busy = creating || readingPauta || !!uploading || !!grading;
    const criteriaDirty = session ? JSON.stringify(criteria) !== JSON.stringify(session.criteria) : false;
    const configDirty = session && config ? JSON.stringify(config) !== JSON.stringify(toConfig(session)) : false;
    const savedPrompts = session && defaults ? toPromptDraft(session, defaults) : null;
    const promptsDirty = !!prompts && !!savedPrompts && JSON.stringify(prompts) !== JSON.stringify(savedPrompts);
    const modelName = (id: string | null) => models.find((m) => m.id === id)?.label ?? id ?? "—";
    const subjectLabel = (key: string | null) => subjects.find((s) => s.subject === key)?.label ?? key ?? "—";
    const policyOf = subjects.find((s) => s.subject === (session?.subject ?? "general")) ?? subjects.find((s) => s.subject === "general");

    async function createSession(file: File | undefined) {
        if (!file) return;
        setMessage(null);
        setCreating(true);
        try {
            const r = await uploadTo<{ session: { id: string } }>("/api/admin/quick-grading", file, newTitle.trim() ? { title: newTitle.trim() } : {});
            setNewTitle("");
            await loadList();
            setSelectedId(r.session.id);
        } catch (e) {
            setMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo crear la sesión" });
        } finally {
            setCreating(false);
            if (pautaInput.current) pautaInput.current.value = "";
        }
    }

    async function rereadPauta() {
        if (!session || !window.confirm("¿Volver a leer la pauta con el Agente de pauta? Reemplaza las preguntas actuales y cuesta una llamada al modelo.")) return;
        setReadingPauta(true);
        try {
            await api(`/api/admin/quick-grading/${session.id}/pauta`, { method: "POST" });
            await Promise.all([loadSession(session.id), loadList()]);
        } catch (e) {
            setMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo leer la pauta" });
        } finally {
            setReadingPauta(false);
        }
    }

    async function patch(body: Record<string, unknown>, okText?: string) {
        if (!session) return;
        try {
            await api(`/api/admin/quick-grading/${session.id}`, json("PATCH", body));
            const { session: fresh, defaults: d } = await loadSession(session.id, false);
            // Solo se reemplaza lo que se guardó: cambiar la asignatura no pisa una edición en curso.
            if ("criteria" in body) setCriteria(fresh.criteria);
            if ("passingPct" in body) setConfig(toConfig(fresh));
            if (prompts && ("graderSystem" in body || "transcribeSystem" in body)) {
                const now = toPromptDraft(fresh, d);
                setPrompts("graderSystem" in body
                    ? { ...prompts, graderSystem: now.graderSystem, graderInstructions: now.graderInstructions }
                    : { ...prompts, transcribeSystem: now.transcribeSystem, transcribePrompt: now.transcribePrompt, transcribeModelOverride: now.transcribeModelOverride });
            }
            if (okText) setMessage({ kind: "success", text: okText });
            await loadList();
        } catch (e) {
            setMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo guardar" });
        }
    }

    async function uploadExams(list: FileList | null) {
        const files = Array.from(list ?? []);
        if (!session || files.length === 0) return;
        setMessage(null);
        const errors: string[] = [];
        setUploading({ done: 0, total: files.length });
        for (let i = 0; i < files.length; i++) {
            try {
                await uploadTo(`/api/admin/quick-grading/${session.id}/files`, files[i]);
            } catch (e) {
                errors.push(`${files[i].name}: ${e instanceof Error ? e.message : "error"}`);
            }
            setUploading({ done: i + 1, total: files.length });
        }
        setUploading(null);
        if (examsInput.current) examsInput.current.value = "";
        await Promise.all([loadSession(session.id, false), loadList()]);
        setMessage(errors.length
            ? { kind: "warning", text: `Se subieron ${files.length - errors.length} de ${files.length}. ${errors.join(" · ")}` }
            : { kind: "success", text: `${files.length} ${files.length === 1 ? "examen subido" : "exámenes subidos"}. Quedan pendientes de corregir.` });
    }

    async function gradeFiles(targets: QFile[]) {
        if (!session || targets.length === 0) return;
        if (criteriaDirty || configDirty || promptsDirty) {
            setMessage({ kind: "warning", text: "Hay cambios sin guardar en las preguntas, la configuración o los prompts: guárdalos (o descártalos) antes de corregir." });
            return;
        }
        setMessage(null);
        const errors: string[] = [];
        for (let i = 0; i < targets.length; i++) {
            setGrading({ done: i, total: targets.length, current: targets[i].name });
            try {
                await api(`/api/admin/quick-grading/${session.id}/files/${targets[i].id}/grade`, json("POST", { retranscribe }));
            } catch (e) {
                errors.push(`${targets[i].name}: ${e instanceof Error ? e.message : "error"}`);
            }
            await loadSession(session.id, false);
        }
        setGrading(null);
        await loadList();
        if (errors.length) setMessage({ kind: "warning", text: errors.join(" · ") });
    }

    async function deleteFile(f: QFile) {
        if (!session || !window.confirm(`¿Borrar "${f.name}" y sus ${f.runs.length} correcciones?`)) return;
        await api(`/api/admin/quick-grading/${session.id}/files/${f.id}`, { method: "DELETE" }).catch(() => null);
        await Promise.all([loadSession(session.id, false), loadList()]);
    }

    async function deleteSession() {
        if (!session || !window.confirm(`¿Borrar la sesión "${session.title}" con su pauta, ${session.files.length} exámenes y todas sus correcciones?`)) return;
        await api(`/api/admin/quick-grading/${session.id}`, { method: "DELETE" }).catch(() => null);
        setSession(null);
        const list = await loadList();
        setSelectedId(list[0]?.id ?? null);
    }

    async function saveTranscription(f: QFile, value: string | null) {
        if (!session) return;
        try {
            await api(`/api/admin/quick-grading/${session.id}/files/${f.id}`, json("PATCH", { transcription: value }));
            setTranscriptDraft(null);
            await loadSession(session.id, false);
            setMessage({ kind: "success", text: value ? "Transcripción guardada: la próxima corrección en dos pasos la usa." : "Transcripción borrada: la próxima corrección en dos pasos transcribe de nuevo." });
        } catch (e) {
            setMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo guardar" });
        }
    }

    const files = session?.files ?? [];
    const pending = files.filter((f) => f.runs.length === 0);
    const latest = files.map((f) => f.runs[0]).filter((r): r is Run => !!r);
    const okLatest = latest.filter((r) => r.status === "ok");
    const allRuns = files.flatMap((f) => f.runs);
    const sumIn = allRuns.reduce((n, r) => n + runIn(r), 0) + (session?.pautaPromptTokens ?? 0);
    const sumOut = allRuns.reduce((n, r) => n + runOut(r), 0) + (session?.pautaCompletionTokens ?? 0);
    const sumCost = allRuns.reduce((n, r) => n + (r.costUsd ?? 0), 0) + (session?.pautaCostUsd ?? 0);
    const viewFile = files.find((f) => f.id === viewFileId) ?? null;
    const viewRun = viewFile ? viewFile.runs.find((r) => r.id === viewRunId) ?? viewFile.runs[0] ?? null : null;

    return (
        <div className="d-flex flex-column gap-3">
            {message && <div className={`alert alert-${message.kind} py-2 small mb-0`}>{message.text}</div>}

            {/* ── Sesiones ─────────────────────────────────────────────── */}
            <div className="card border-0 shadow-sm">
                <div className="card-body d-flex flex-column gap-3">
                    <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap">
                        <div>
                            <h2 className="h6 fw-semibold mb-1 d-flex align-items-center gap-2"><Zap size={16} /> Sesiones</h2>
                            <p className="small text-secondary mb-0">Cada sesión es una pauta con sus exámenes. Para empezar, sube la pauta: el Agente de pauta propone las preguntas y la asignatura.</p>
                        </div>
                        <div className="d-flex gap-2 align-items-center flex-wrap">
                            <input className="form-control form-control-sm" style={{ width: 220 }} placeholder="Nombre (opcional)" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
                            <input ref={pautaInput} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="d-none" onChange={(e) => void createSession(e.target.files?.[0])} />
                            <button type="button" className="btn btn-primary btn-sm d-flex align-items-center gap-1" disabled={busy} onClick={() => pautaInput.current?.click()}>
                                {creating ? <span className="spinner-border spinner-border-sm" role="status" /> : <Plus size={14} />}
                                {creating ? "Subiendo y leyendo la pauta…" : "Nueva sesión (subir pauta)"}
                            </button>
                        </div>
                    </div>
                    {sessions.length > 0 && (
                        <div className="table-responsive">
                            <table className="table table-sm table-hover small align-middle mb-0" style={{ fontVariantNumeric: "tabular-nums" }}>
                                <thead>
                                    <tr className="text-secondary">
                                        <th>Sesión</th><th>Asignatura</th><th className="text-end">Exámenes</th><th className="text-end"><Help k="corrections">Correcciones</Help></th>
                                        <th className="text-end"><Help k="qTokensIn">Tokens entrada</Help></th><th className="text-end"><Help k="qTokensOut">Tokens salida</Help></th><th className="text-end"><Help k="qCost">Costo</Help></th><th>Fecha</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {sessions.map((s) => (
                                        <tr key={s.id} role="button" className={s.id === selectedId ? "table-active" : ""} onClick={() => setSelectedId(s.id)}>
                                            <td><div className="fw-medium">{s.title}</div><div className="text-secondary">{s.pautaName}</div></td>
                                            <td>{subjectLabel(s.subject)}</td>
                                            <td className="text-end">{s.files}</td>
                                            <td className="text-end">{s.runs}{s.failed ? <span className="text-danger"> ({s.failed} fallidas)</span> : ""}</td>
                                            <td className="text-end">{tok(s.promptTokens)}</td>
                                            <td className="text-end">{tok(s.completionTokens)}</td>
                                            <td className="text-end">{usd(s.costUsd)}</td>
                                            <td className="text-secondary text-nowrap">{new Date(s.createdAt).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" })}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {session && config && (
                <>
                    {/* ── Pauta y configuración ──────────────────────────── */}
                    <div className="row g-3">
                        <div className="col-12 col-xl-6">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body d-flex flex-column gap-2">
                                    <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap">
                                        <div>
                                            <h2 className="h6 fw-semibold mb-0">{session.title}</h2>
                                            <div className="small text-secondary">
                                                Pauta: <a href={session.pautaFileUrl} target="_blank" rel="noreferrer">{session.pautaName} <ExternalLink size={11} /></a>
                                                {session.pautaModelLabel && <> · leída con {session.pautaModelLabel} · {tok(session.pautaPromptTokens)} tokens entrada / {tok(session.pautaCompletionTokens)} salida · {usd(session.pautaCostUsd)}</>}
                                            </div>
                                        </div>
                                        <div className="d-flex gap-2">
                                            <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" disabled={busy} onClick={() => void rereadPauta()}>
                                                {readingPauta ? <span className="spinner-border spinner-border-sm" role="status" /> : <RefreshCw size={13} />} Volver a leer la pauta
                                            </button>
                                            <button type="button" className="btn btn-outline-danger btn-sm" disabled={busy} onClick={() => void deleteSession()} title="Borrar la sesión"><Trash2 size={13} /></button>
                                        </div>
                                    </div>
                                    {session.pautaError && <div className="alert alert-warning py-2 small mb-0">{session.pautaError}</div>}

                                    <div className="d-flex align-items-center gap-2 flex-wrap">
                                        <label className="small fw-medium" htmlFor="qg-subject">Asignatura</label>
                                        <select id="qg-subject" className="form-select form-select-sm w-auto" value={session.subject ?? ""} onChange={(e) => void patch({ subject: e.target.value || null })}>
                                            <option value="">Sin asignatura (política General)</option>
                                            {subjects.map((s) => <option key={s.subject} value={s.subject}>{s.label}</option>)}
                                        </select>
                                        <span className="small text-secondary">{session.subjectSource === "profesor" ? "fijada a mano" : session.subject ? "detectada por el Agente de pauta" : ""}</span>
                                    </div>
                                    {session.subjectReason && session.subjectSource !== "profesor" && <div className="small text-secondary">{session.subjectReason}</div>}

                                    <div className="table-responsive">
                                        <table className="table table-sm small align-middle mb-0">
                                            <thead>
                                                <tr className="text-secondary">
                                                    <th style={{ width: 28 }}>
                                                        <button type="button" className="btn btn-link btn-sm p-0" title={openRows.size === criteria.length ? "Contraer todas" : "Ver el enunciado y la respuesta de todas"}
                                                            onClick={() => setOpenRows(openRows.size === criteria.length ? new Set() : new Set(criteria.map((_, i) => i)))}>
                                                            {openRows.size === criteria.length && criteria.length > 0 ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                                        </button>
                                                    </th>
                                                    <th>Pregunta</th><th className="text-end" style={{ width: 110 }}>Puntaje máx.</th><th style={{ width: 32 }} />
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {criteria.map((c, i) => {
                                                    const open = openRows.has(i);
                                                    const toggle = () => setOpenRows((rows) => { const n = new Set(rows); if (n.has(i)) n.delete(i); else n.add(i); return n; });
                                                    const set = (patchC: Partial<Criterion>) => setCriteria((cs) => cs.map((x, k) => (k === i ? { ...x, ...patchC } : x)));
                                                    return (
                                                        <Fragment key={`${c.id}-${i}`}>
                                                            <tr className={open ? "border-bottom-0" : ""}>
                                                                <td className="align-top pt-2">
                                                                    <button type="button" className="btn btn-link btn-sm p-0" aria-expanded={open} title={open ? "Ocultar el detalle" : "Ver el enunciado y la respuesta de referencia"} onClick={toggle}>
                                                                        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                                                    </button>
                                                                </td>
                                                                <td>
                                                                    <input className="form-control form-control-sm" value={c.name} aria-label="Código de la pregunta"
                                                                        onChange={(e) => set({ name: e.target.value })} />
                                                                    {!open && c.description && (
                                                                        <div role="button" className="text-secondary mt-1 text-truncate" style={{ maxWidth: 420 }} title={c.description} onClick={toggle}>{c.description}</div>
                                                                    )}
                                                                </td>
                                                                <td className="align-top">
                                                                    <input className="form-control form-control-sm text-end" type="number" min={0} step={0.5} value={c.maxScore} aria-label="Puntaje máximo"
                                                                        onChange={(e) => set({ maxScore: Number(e.target.value) })} />
                                                                </td>
                                                                <td className="align-top pt-2"><button type="button" className="btn btn-link btn-sm p-0 text-danger" title="Quitar" onClick={() => setCriteria((cs) => cs.filter((_, k) => k !== i))}><Trash2 size={13} /></button></td>
                                                            </tr>
                                                            {open && (
                                                                <tr>
                                                                    <td />
                                                                    <td colSpan={3} className="pb-3">
                                                                        <label className="form-label small text-secondary mb-1" htmlFor={`qg-desc-${i}`}>Enunciado (lo que pide la pregunta)</label>
                                                                        <textarea id={`qg-desc-${i}`} className="form-control form-control-sm mb-2" rows={2} value={c.description ?? ""}
                                                                            onChange={(e) => set({ description: e.target.value || null })} />
                                                                        <label className="form-label small text-secondary mb-1" htmlFor={`qg-ref-${i}`}>Respuesta de referencia (según la pauta)</label>
                                                                        <textarea id={`qg-ref-${i}`} className="form-control form-control-sm font-monospace" rows={3} style={{ fontSize: "0.78rem" }} value={c.referenceAnswer ?? ""}
                                                                            onChange={(e) => set({ referenceAnswer: e.target.value || null })} />
                                                                    </td>
                                                                </tr>
                                                            )}
                                                        </Fragment>
                                                    );
                                                })}
                                                <tr>
                                                    <td />
                                                    <td>
                                                        <button type="button" className="btn btn-link btn-sm p-0 d-flex align-items-center gap-1"
                                                            onClick={() => setCriteria((cs) => [...cs, { id: `q${Date.now()}`, name: `P${cs.length + 1}`, maxScore: 1, description: null, referenceAnswer: null }])}>
                                                            <Plus size={13} /> Agregar pregunta
                                                        </button>
                                                    </td>
                                                    <td className="text-end fw-semibold">{num(criteria.reduce((n, c) => n + (Number(c.maxScore) || 0), 0), 2)}</td>
                                                    <td />
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                    <div className="form-text mt-0">
                                        Las preguntas, el enunciado y la respuesta de referencia los extrajo el Agente de pauta: ábrelas con <ChevronRight size={11} /> para revisarlos. El Grader recibe solo el código y el puntaje máximo (la pauta completa va adjunta); el enunciado y la referencia le llegan solo si el prompt usa <code>{"{{preguntas_detalle}}"}</code>.
                                    </div>
                                    {criteriaDirty && (
                                        <div className="d-flex justify-content-end gap-2">
                                            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setCriteria(session.criteria)}>Descartar</button>
                                            <button type="button" className="btn btn-primary btn-sm d-flex align-items-center gap-1" onClick={() => void patch({ criteria }, "Preguntas guardadas.")}><Save size={13} /> Guardar preguntas</button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        <div className="col-12 col-xl-6">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body d-flex flex-column gap-2">
                                    <h2 className="h6 fw-semibold mb-0">Ruta y configuración</h2>
                                    <p className="small text-secondary mb-0">Por defecto, todo sale de la tabla de ruteo de la asignatura, igual que en una evaluación. Cambia lo que quieras probar.</p>
                                    <div className="row g-2">
                                        <div className="col-12 col-md-7">
                                            <label className="form-label small fw-medium mb-1" htmlFor="qg-model">Modelo del Grader</label>
                                            <select id="qg-model" className="form-select form-select-sm" value={config.modelOverride} onChange={(e) => setConfig({ ...config, modelOverride: e.target.value })}>
                                                <option value="">Según la tabla de ruteo{policyOf ? ` (${models.find((m) => m.id === policyOf.model)?.label ?? policyOf.model})` : ""}</option>
                                                {models.map((m) => <option key={m.id} value={m.id} disabled={!m.available}>{m.label} ({m.provider}){m.available ? "" : " · sin clave"}</option>)}
                                            </select>
                                        </div>
                                        <div className="col-6 col-md-5">
                                            <label className="form-label small fw-medium mb-1" htmlFor="qg-temp">Temperatura</label>
                                            <input id="qg-temp" className="form-control form-control-sm" inputMode="decimal" placeholder="según la tabla" value={config.temperatureOverride} onChange={(e) => setConfig({ ...config, temperatureOverride: e.target.value })} />
                                        </div>
                                        <div className="col-6 col-md-4">
                                            <label className="form-label small fw-medium mb-1" htmlFor="qg-two">Dos pasos (Ingesta)</label>
                                            <select id="qg-two" className="form-select form-select-sm" value={config.twoStep} onChange={(e) => setConfig({ ...config, twoStep: e.target.value })}>
                                                <option value="">Según la tabla ({policyOf?.twoStep ? "sí" : "no"})</option><option value="si">Sí</option><option value="no">No</option>
                                            </select>
                                        </div>
                                        <div className="col-6 col-md-4">
                                            <label className="form-label small fw-medium mb-1" htmlFor="qg-tools">Herramientas de cálculo</label>
                                            <select id="qg-tools" className="form-select form-select-sm" value={config.tools} onChange={(e) => setConfig({ ...config, tools: e.target.value })}>
                                                <option value="">Según la tabla ({policyOf?.tools ? "sí" : "no"})</option><option value="si">Sí</option><option value="no">No</option>
                                            </select>
                                        </div>
                                        <div className="col-6 col-md-4">
                                            <label className="form-label small fw-medium mb-1" htmlFor="qg-pass">% para el 4,0</label>
                                            <input id="qg-pass" className="form-control form-control-sm" type="number" min={1} max={99} value={config.passingPct} onChange={(e) => setConfig({ ...config, passingPct: e.target.value })} />
                                        </div>
                                        <div className="col-12">
                                            <label className="form-label small fw-medium mb-1" htmlFor="qg-extra">Instrucciones adicionales al Grader</label>
                                            <textarea id="qg-extra" className="form-control form-control-sm" rows={2} value={config.extraContext} onChange={(e) => setConfig({ ...config, extraContext: e.target.value })} />
                                        </div>
                                    </div>
                                    {configDirty && (
                                        <div className="d-flex justify-content-end gap-2">
                                            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setConfig(toConfig(session))}>Descartar</button>
                                            <button type="button" className="btn btn-primary btn-sm d-flex align-items-center gap-1"
                                                onClick={() => void patch({
                                                    modelOverride: config.modelOverride || null,
                                                    temperatureOverride: config.temperatureOverride.trim() === "" ? null : config.temperatureOverride,
                                                    twoStep: fromTri(config.twoStep),
                                                    tools: fromTri(config.tools),
                                                    passingPct: config.passingPct,
                                                    extraContext: config.extraContext,
                                                }, "Configuración guardada.")}>
                                                <Save size={13} /> Guardar configuración
                                            </button>
                                        </div>
                                    )}
                                    <div className="border rounded-3 p-2 bg-light small">
                                        {routeError ? <span className="text-danger">{routeError}</span> : route && (
                                            <>
                                                <div className="fw-semibold mb-1">Ruta que se usará</div>
                                                <div>
                                                    {route.subjectLabel} · Grader {route.modelLabel} · temperatura {route.temperature ?? "por defecto"}
                                                    {route.thinking === "adaptive" ? ` · razonamiento${route.effort ? ` ${route.effort}` : ""}` : ""}
                                                    {" · "}{route.twoStep ? `dos pasos (transcribe ${route.transcribeModel})` : "un paso"}{route.tools ? " · con herramientas" : ""}
                                                </div>
                                                <div className="text-secondary mt-1">{route.reasoning}</div>
                                            </>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* ── Prompts y explicación ───────────────────────────── */}
                    {prompts && defaults && savedPrompts && (
                        <PromptConfig
                            draft={prompts}
                            setDraft={setPrompts}
                            saved={savedPrompts}
                            defaults={defaults}
                            preview={preview}
                            route={route}
                            models={models}
                            busy={busy}
                            onSave={(body, okText) => patch(body, okText)}
                        />
                    )}

                    {/* ── Exámenes ─────────────────────────────────────────── */}
                    <div className="card border-0 shadow-sm">
                        <div className="card-body d-flex flex-column gap-3">
                            <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap">
                                <div>
                                    <h2 className="h6 fw-semibold mb-1">Exámenes ({files.length})</h2>
                                    <div className="small text-secondary">
                                        Total de la sesión, con la lectura de la pauta: {tok(sumIn)} tokens entrada · {tok(sumOut)} salida · {usd(sumCost)}
                                        {okLatest.length > 0 && <> · nota promedio {num(okLatest.reduce((n, r) => n + (r.grade ?? 0), 0) / okLatest.length)}</>}
                                    </div>
                                </div>
                                <div className="d-flex gap-2 align-items-center flex-wrap">
                                    <input ref={examsInput} type="file" multiple accept="application/pdf,image/png,image/jpeg,image/webp" className="d-none" onChange={(e) => void uploadExams(e.target.files)} />
                                    <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" disabled={busy} onClick={() => examsInput.current?.click()}>
                                        {uploading ? <span className="spinner-border spinner-border-sm" role="status" /> : <FileUp size={14} />}
                                        {uploading ? `Subiendo ${uploading.done}/${uploading.total}…` : "Subir exámenes (varios)"}
                                    </button>
                                    <div className="form-check small mb-0" title="Si no se marca, en dos pasos se reutiliza la transcripción guardada del examen, como en producción.">
                                        <input id="qg-retr" type="checkbox" className="form-check-input" checked={retranscribe} onChange={(e) => setRetranscribe(e.target.checked)} />
                                        <label className="form-check-label" htmlFor="qg-retr">Transcribir de nuevo</label>
                                    </div>
                                    <button type="button" className="btn btn-primary btn-sm d-flex align-items-center gap-1" disabled={busy || pending.length === 0 || session.criteria.length === 0} onClick={() => void gradeFiles(pending)}>
                                        <Play size={13} /> Corregir pendientes ({pending.length})
                                    </button>
                                    <button type="button" className="btn btn-outline-primary btn-sm" disabled={busy || files.length === 0 || session.criteria.length === 0} onClick={() => void gradeFiles(files)}>
                                        Corregir todos ({files.length})
                                    </button>
                                </div>
                            </div>
                            {grading && (
                                <div className="small text-secondary d-flex align-items-center gap-2">
                                    <span className="spinner-border spinner-border-sm" role="status" /> Corrigiendo {grading.done + 1} de {grading.total}: {grading.current}…
                                </div>
                            )}
                            {session.criteria.length === 0 && <div className="small text-warning-emphasis">Define al menos una pregunta con puntaje para poder corregir.</div>}

                            {files.length === 0 ? (
                                <p className="small text-secondary mb-0">Todavía no hay exámenes. Sube uno o varios PDF.</p>
                            ) : (
                                <div className="table-responsive">
                                    <table className="table table-sm table-hover small align-middle mb-0" style={{ fontVariantNumeric: "tabular-nums" }}>
                                        <thead>
                                            <tr className="text-secondary">
                                                <th>Examen</th><th className="text-end"><Help k="score">Puntaje</Help></th><th className="text-end"><Help k="grade">Nota</Help></th><th className="text-end"><Help k="confidence">Confianza</Help></th>
                                                <th>Ruta</th><th className="text-end"><Help k="qTokensIn">Tokens entrada</Help></th><th className="text-end"><Help k="qTokensOut">Tokens salida</Help></th>
                                                <th className="text-end"><Help k="qCost">Costo</Help></th><th className="text-end"><Help k="gradeTime">Tiempo</Help></th><th className="text-end"><Help k="corrections">Correcciones</Help></th><th />
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {files.map((f) => {
                                                const r = f.runs[0];
                                                return (
                                                    <tr key={f.id} role="button" className={f.id === viewFileId ? "table-active" : ""} onClick={() => { setViewFileId(f.id); setViewRunId(null); setTranscriptDraft(null); }}>
                                                        <td className="fw-medium">{f.name}</td>
                                                        {!r ? (
                                                            <td colSpan={8} className="text-secondary">Pendiente</td>
                                                        ) : r.status !== "ok" ? (
                                                            <td colSpan={8} className="text-danger">{r.errorMessage}</td>
                                                        ) : (
                                                            <>
                                                                <td className="text-end">{num(r.totalScore, 2)} / {num(r.maxScore, 2)}</td>
                                                                <td className="text-end fw-semibold">{num(r.grade)}</td>
                                                                <td className="text-end">{r.confidence === null ? "—" : `${Math.round(r.confidence * 100)} %`}</td>
                                                                <td className="text-secondary">{modelName(r.model)}{r.twoStep ? ` · 2 pasos${r.transcriptionMode === "reutilizada" ? " (reutilizada)" : ""}` : " · 1 paso"}{r.tools ? " · herram." : ""}</td>
                                                                <td className="text-end" title={`Ingesta ${tok(r.transcribePromptTokens)} · Grader ${tok(r.gradePromptTokens)}`}>{tok(runIn(r))}</td>
                                                                <td className="text-end" title={`Ingesta ${tok(r.transcribeCompletionTokens)} · Grader ${tok(r.gradeCompletionTokens)}`}>{tok(runOut(r))}</td>
                                                                <td className="text-end">{usd(r.costUsd)}</td>
                                                                <td className="text-end">{r.seconds.toFixed(0)} s</td>
                                                            </>
                                                        )}
                                                        <td className="text-end">{f.runs.length}</td>
                                                        <td className="text-end text-nowrap" onClick={(e) => e.stopPropagation()}>
                                                            <a className="btn btn-link btn-sm p-0 me-2" href={f.fileUrl} target="_blank" rel="noreferrer" title="Ver el examen"><ExternalLink size={13} /></a>
                                                            <button type="button" className="btn btn-link btn-sm p-0 me-2" title="Corregir este examen" disabled={busy || session.criteria.length === 0} onClick={() => void gradeFiles([f])}><Play size={13} /></button>
                                                            <button type="button" className="btn btn-link btn-sm p-0 text-danger" title="Borrar" disabled={busy} onClick={() => void deleteFile(f)}><Trash2 size={13} /></button>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* ── Detalle de un examen ─────────────────────────────── */}
                    {viewFile && (
                        <div className="card border-0 shadow-sm">
                            <div className="card-body d-flex flex-column gap-3">
                                <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap">
                                    <h2 className="h6 fw-semibold mb-0">{viewFile.name}</h2>
                                    <ul className="nav nav-pills small">
                                        {(["resultado", "transcripcion", "historial"] as const).map((t) => (
                                            <li key={t} className="nav-item">
                                                <button type="button" className={`nav-link py-1 px-2 ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
                                                    {t === "resultado" ? "Resultado" : t === "transcripcion" ? "Transcripción" : `Historial (${viewFile.runs.length})`}
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </div>

                                {tab === "resultado" && (!viewRun ? (
                                    <p className="small text-secondary mb-0">Este examen todavía no se corrige.</p>
                                ) : viewRun.status !== "ok" ? (
                                    <div className="alert alert-danger py-2 small mb-0">{viewRun.errorMessage}</div>
                                ) : (
                                    <>
                                        <div className="d-flex flex-wrap gap-4 small">
                                            <div><div className="text-secondary"><Help k="grade">Nota</Help></div><div className="fs-4 fw-semibold">{num(viewRun.grade)}</div></div>
                                            <div><div className="text-secondary"><Help k="score">Puntaje</Help></div><div className="fs-4 fw-semibold">{num(viewRun.totalScore, 2)} / {num(viewRun.maxScore, 2)}</div></div>
                                            <div><div className="text-secondary"><Help k="confidence">Confianza</Help></div><div className="fs-4 fw-semibold">{viewRun.confidence === null ? "—" : `${Math.round(viewRun.confidence * 100)} %`}</div></div>
                                            <div>
                                                <div className="text-secondary"><Help k="qTokensIn">Tokens (entrada / salida)</Help></div>
                                                <div>Ingesta: {tok(viewRun.transcribePromptTokens)} / {tok(viewRun.transcribeCompletionTokens)}{viewRun.transcriptionMode === "reutilizada" ? " (transcripción reutilizada)" : ""}</div>
                                                <div>Grader: {tok(viewRun.gradePromptTokens)} / {tok(viewRun.gradeCompletionTokens)}</div>
                                            </div>
                                            <div><div className="text-secondary"><Help k="qCost">Costo · tiempo</Help></div><div>{usd(viewRun.costUsd)} · {viewRun.seconds.toFixed(0)} s</div></div>
                                        </div>
                                        {viewRun.totalSource === "total_ia" && <div className="small text-warning-emphasis">La IA no puntuó todas las preguntas: la nota sale de su total, no de la suma por pregunta.</div>}
                                        {viewRun.ingestaFallback && <div className="small text-warning-emphasis">{viewRun.ingestaFallback}</div>}
                                        <div className="table-responsive">
                                            <table className="table table-sm small mb-0">
                                                <thead><tr className="text-secondary"><th>Pregunta</th><th className="text-end"><Help k="score">Puntaje</Help></th><th>Comentario</th></tr></thead>
                                                <tbody style={{ fontVariantNumeric: "tabular-nums" }}>
                                                    {viewRun.questionScores.map((q) => (
                                                        <tr key={q.name}>
                                                            <td className="fw-medium text-nowrap">{q.name}</td>
                                                            <td className="text-end text-nowrap">{q.score === null ? <span className="text-danger">sin puntaje</span> : num(q.score, 2)} / {num(q.maxScore, 2)}</td>
                                                            <td>{q.comment}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                        <div>
                                            <h3 className="small fw-semibold mb-1">Retroalimentación general</h3>
                                            <p className="small mb-0" style={{ whiteSpace: "pre-wrap" }}>{viewRun.generalFeedback}</p>
                                        </div>
                                        <details>
                                            <summary className="small fw-semibold">Razonamiento del Grader</summary>
                                            <pre className="bg-light rounded-2 p-2 mt-1 mb-0 small text-body" style={{ whiteSpace: "pre-wrap", maxHeight: 420, overflow: "auto" }}>{viewRun.reasoning}</pre>
                                        </details>
                                        <details>
                                            <summary className="small fw-semibold">Ruta del Router</summary>
                                            <div className="small text-secondary mt-1">{viewRun.routingReasoning}</div>
                                        </details>
                                        {viewRun.userPromptUsed && (
                                            <details>
                                                <summary className="small fw-semibold">
                                                    Prompt que recibió el Grader ({viewRun.graderPromptLabel ?? "por defecto"}{viewRun.twoStep ? `; transcripción ${viewRun.transcriptionMode === "reutilizada" ? "reutilizada" : `con prompt ${viewRun.transcribePromptLabel ?? "por defecto"}`}` : ""})
                                                </summary>
                                                <div className="small text-secondary mt-1">System prompt</div>
                                                <pre className="bg-light rounded-2 p-2 mb-1 small text-body" style={{ whiteSpace: "pre-wrap", maxHeight: 200, overflow: "auto" }}>{viewRun.systemPromptUsed}</pre>
                                                <div className="small text-secondary">Instrucciones (después de la pauta adjunta y antes del {viewRun.twoStep && viewRun.transcriptionMode ? "texto de la transcripción" : "PDF del examen"})</div>
                                                <pre className="bg-light rounded-2 p-2 mb-0 small text-body" style={{ whiteSpace: "pre-wrap", maxHeight: 420, overflow: "auto" }}>{viewRun.userPromptUsed}</pre>
                                            </details>
                                        )}
                                    </>
                                ))}

                                {tab === "transcripcion" && (
                                    <div className="d-flex flex-column gap-2">
                                        <div className="small text-secondary">
                                            {viewFile.transcription
                                                ? `Guardada${viewFile.transcriptionModel ? ` (${viewFile.transcriptionModel})` : ""}${viewFile.transcribedAt ? `, ${new Date(viewFile.transcribedAt).toLocaleString("es-CL")}` : ""}. En dos pasos, la próxima corrección la reutiliza salvo que marques "Transcribir de nuevo".`
                                                : "Sin transcripción guardada: se hace al corregir en dos pasos."}
                                        </div>
                                        <textarea className="form-control font-monospace small" rows={16} value={transcriptDraft ?? viewFile.transcription ?? ""}
                                            onChange={(e) => setTranscriptDraft(e.target.value)} placeholder="Puedes pegar o escribir una transcripción para que el Grader corrija sobre ella." />
                                        <div className="d-flex justify-content-end gap-2">
                                            {viewFile.transcription && <button type="button" className="btn btn-outline-danger btn-sm" onClick={() => void saveTranscription(viewFile, null)}>Borrar transcripción</button>}
                                            <button type="button" className="btn btn-primary btn-sm" disabled={transcriptDraft === null} onClick={() => void saveTranscription(viewFile, transcriptDraft)}>Guardar transcripción</button>
                                        </div>
                                    </div>
                                )}

                                {tab === "historial" && (
                                    <div className="table-responsive">
                                        <table className="table table-sm table-hover small align-middle mb-0" style={{ fontVariantNumeric: "tabular-nums" }}>
                                            <thead>
                                                <tr className="text-secondary">
                                                    <th>Fecha</th><th>Ruta</th><th className="text-end"><Help k="score">Puntaje</Help></th><th className="text-end"><Help k="grade">Nota</Help></th>
                                                    <th className="text-end">Ingesta entrada / salida</th><th className="text-end">Grader entrada / salida</th><th className="text-end"><Help k="qCost">Costo</Help></th><th className="text-end"><Help k="gradeTime">Tiempo</Help></th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {viewFile.runs.map((r) => (
                                                    <Fragment key={r.id}>
                                                        <tr role="button" className={r.id === viewRun?.id ? "table-active" : ""} onClick={() => { setViewRunId(r.id); setTab("resultado"); }}>
                                                            <td className="text-nowrap">{new Date(r.createdAt).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" })}</td>
                                                            <td className="text-secondary">{subjectLabel(r.subject)} · {modelName(r.model)}{r.twoStep ? " · 2 pasos" : " · 1 paso"}{r.tools ? " · herram." : ""}{r.temperature !== null ? ` · t ${r.temperature}` : ""}{r.graderPromptLabel === "modificado" ? " · prompt propio" : ""}</td>
                                                            {r.status === "ok" ? (
                                                                <>
                                                                    <td className="text-end">{num(r.totalScore, 2)} / {num(r.maxScore, 2)}</td>
                                                                    <td className="text-end fw-semibold">{num(r.grade)}</td>
                                                                </>
                                                            ) : <td colSpan={2} className="text-danger">Falló</td>}
                                                            <td className="text-end">{tok(r.transcribePromptTokens)} / {tok(r.transcribeCompletionTokens)}</td>
                                                            <td className="text-end">{tok(r.gradePromptTokens)} / {tok(r.gradeCompletionTokens)}</td>
                                                            <td className="text-end">{usd(r.costUsd)}</td>
                                                            <td className="text-end">{r.seconds.toFixed(0)} s</td>
                                                        </tr>
                                                    </Fragment>
                                                ))}
                                            </tbody>
                                        </table>
                                        <div className="form-text">Haz clic en una corrección para ver su resultado.</div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
