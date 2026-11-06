"use client";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, ExternalLink, FileUp, FlaskConical, Import, Pencil, Play, RotateCcw, Trash2 } from "lucide-react";
import { expectedHits, lineDiff } from "@/lib/transcriptionStats";
import { summarizeExperiment, type ExperimentSummary, type FileSummary, type LabRunData } from "@/lib/transcriptionLab";
import { Help, type MetricKey } from "@/components/MetricHelp";

// 05-nov-2026: laboratorio de transcripción. 06-nov-2026: los exámenes se suben
// directo (varios a la vez, sin evaluación) o se importan desde entregas, la
// referencia y los valores esperados quedan guardados por archivo, y cada
// experimento queda en la base con todas sus corridas. Un experimento corre el
// mismo prompt sobre los archivos elegidos, N veces cada uno; la pantalla
// llama a la API un archivo a la vez y muestra el avance.

type ModelOption = { id: string; label: string; provider: string; available: boolean };
type LabFile = {
    id: string;
    name: string;
    fileUrl: string;
    sizeBytes: number | null;
    kind: "examen" | "pauta";
    referenceText: string | null;
    expectedValues: string | null;
    imported: boolean;
    createdAt: string;
};
type Importable = { id: string; title: string; course: string; submissions: { id: string; student: string; imported: boolean }[] };
type ExperimentRow = {
    id: string;
    label: string;
    notes: string | null;
    model: string;
    system: string;
    prompt: string;
    temperature: number | null;
    maxTokens: number;
    highResolution: boolean;
    minimalThinking: boolean;
    runsPerFile: number;
    pautaFileId: string | null;
    promptIsDefault: boolean;
    createdAt: string;
    fileCount: number;
    summary: Omit<ExperimentSummary, "files">;
};
type LabData = {
    defaults: { system: string; prompt: string; model: string };
    models: ModelOption[];
    files: LabFile[];
    experiments: ExperimentRow[];
    importable: Importable[];
};
type Detail = ExperimentRow & { runs: LabRunData[] };

type Config = {
    model: string;
    runsPerFile: number;
    highResolution: boolean;
    minimalThinking: boolean;
    temperature: string;
    maxTokens: number;
    pautaFileId: string;
    system: string;
    prompt: string;
    label: string;
    notes: string;
};

const STORAGE_DRAFT = "lab-transcripcion:borrador-v2";

function readDraft(): Partial<Config> | null {
    try {
        const raw = window.localStorage.getItem(STORAGE_DRAFT);
        return raw ? (JSON.parse(raw) as Partial<Config>) : null;
    } catch {
        return null;
    }
}

function writeDraft(value: Config) {
    try {
        window.localStorage.setItem(STORAGE_DRAFT, JSON.stringify(value));
    } catch {
        // Sin almacenamiento del navegador: solo se pierde el borrador al recargar.
    }
}

// Con un decimal: un solo número mal leído entre ~500 baja la coincidencia a 99,8 %, no a 100 %.
const pct = (x: number | null | undefined) =>
    x === null || x === undefined ? "—" : `${(Math.floor(x * 1000) / 10).toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
const usd = (x: number | null | undefined) => (x === null || x === undefined ? "—" : `US$ ${x.toFixed(4)}`);
const tok = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n.toLocaleString("es-CL"));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const kb = (n: number | null) =>
    n === null ? "—" : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, init);
    const body = await res.json().catch(() => null);
    if (!body?.success) throw new Error(body?.error ?? `Error ${res.status}`);
    return body as T;
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Sube un archivo al laboratorio: directo a S3 con URL firmada o, si no se puede, a través del servidor. */
async function uploadLabFile(file: File, kind: "examen" | "pauta"): Promise<void> {
    const presign = await api<{ mode: string; uploadUrl?: string; fileUrl?: string; contentType?: string }>(
        "/api/admin/transcription-lab/files",
        json("POST", { action: "presign", fileName: file.name, size: file.size }),
    );
    if (presign.mode === "direct" && presign.uploadUrl && presign.fileUrl) {
        // Sin CORS en el bucket (p. ej. otro puerto local) el PUT lanza: se sigue por el servidor, como uploadClient.ts.
        const put = await fetch(presign.uploadUrl, { method: "PUT", headers: { "Content-Type": presign.contentType ?? file.type }, body: file }).catch(() => null);
        if (put?.ok) {
            await api("/api/admin/transcription-lab/files", json("POST", { action: "register", fileUrl: presign.fileUrl, name: file.name, size: file.size, kind }));
            return;
        }
    }
    const form = new FormData();
    form.append("file", file);
    form.append("kind", kind);
    await api("/api/admin/transcription-lab/files", { method: "POST", body: form });
}

const MARK = /(\[(?:dudoso|ilegible|tachado|encabezado omitido|sin etiqueta)\]|RESULTADO FINAL:|^=== *P[aá]gina *\d+ *===)/gim;

function Highlighted({ text }: { text: string }) {
    return (
        <>
            {text.split(MARK).map((part, i) => {
                if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
                const lower = part.toLowerCase();
                if (lower === "[dudoso]" || lower === "[ilegible]") return <mark key={i} className="bg-warning-subtle px-1 rounded-1">{part}</mark>;
                if (lower.startsWith("===")) return <strong key={i} className="text-primary">{part}</strong>;
                if (lower === "resultado final:") return <mark key={i} className="bg-success-subtle px-1 rounded-1">{part}</mark>;
                return <mark key={i} className="bg-secondary-subtle text-secondary px-1 rounded-1">{part}</mark>;
            })}
        </>
    );
}

type ShownLine = { kind: "same" | "added" | "removed" | "gap"; text: string };

/** Diferencia por líneas; con onlyChanges deja los cambios con una línea de contexto. */
function diffLines(base: string, text: string, onlyChanges: boolean): ShownLine[] {
    const ops = lineDiff(base, text);
    if (!ops.some((op) => op.kind !== "same")) return [{ kind: "gap", text: "Sin diferencias" }];
    if (!onlyChanges) return ops;
    const changed = (i: number) => ops[i] !== undefined && ops[i].kind !== "same";
    const out: ShownLine[] = [];
    let skipped = 0;
    ops.forEach((op, i) => {
        if (changed(i) || changed(i - 1) || changed(i + 1)) {
            if (skipped) out.push({ kind: "gap", text: `${skipped} líneas iguales` });
            skipped = 0;
            out.push(op);
        } else skipped++;
    });
    if (skipped) out.push({ kind: "gap", text: `${skipped} líneas iguales` });
    return out;
}

function Metric({ label, value, hint, help }: { label: string; value: string; hint?: string; help: MetricKey }) {
    return (
        <div className="col-6 col-md-4 col-xl">
            <div className="border rounded-3 p-2 h-100">
                <div className="small text-secondary"><Help k={help}>{label}</Help></div>
                <div className="fs-5 fw-semibold">{value}</div>
                {hint && <div className="small text-secondary">{hint}</div>}
            </div>
        </div>
    );
}

export function TranscriptionLab() {
    const [data, setData] = useState<LabData | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [config, setConfig] = useState<Config | null>(null);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [uploadKind, setUploadKind] = useState<"examen" | "pauta">("examen");
    const [uploading, setUploading] = useState<{ done: number; total: number; errors: string[] } | null>(null);
    const [showImport, setShowImport] = useState(false);
    const [importAssessment, setImportAssessment] = useState("");
    const [importSelected, setImportSelected] = useState<Set<string>>(new Set());
    const [editingFile, setEditingFile] = useState<string | null>(null);
    const [fileDraft, setFileDraft] = useState({ referenceText: "", expectedValues: "" });
    const [running, setRunning] = useState<{ done: number; total: number; current: string } | null>(null);
    const [message, setMessage] = useState<{ kind: "danger" | "success" | "warning"; text: string } | null>(null);
    const [detail, setDetail] = useState<Detail | null>(null);
    const [detailFile, setDetailFile] = useState(0);
    const [viewRun, setViewRun] = useState(0);
    const [viewMode, setViewMode] = useState<"texto" | "diferencia">("texto");
    const [onlyChanges, setOnlyChanges] = useState(true);
    const fileInput = useRef<HTMLInputElement>(null);

    const reload = useCallback(async () => {
        const lab = await api<LabData>("/api/admin/transcription-lab");
        setData(lab);
        return lab;
    }, []);

    const openDetail = useCallback(async (id: string) => {
        const { experiment } = await api<{ experiment: Detail }>(`/api/admin/transcription-lab/experiments/${id}`);
        setDetail(experiment);
        setDetailFile(0);
        setViewRun(0);
    }, []);

    useEffect(() => {
        api<LabData>("/api/admin/transcription-lab")
            .then((lab) => {
                setData(lab);
                const d = readDraft();
                setConfig({
                    model: d?.model && lab.models.some((m) => m.id === d.model) ? d.model : lab.defaults.model,
                    runsPerFile: d?.runsPerFile ?? 3,
                    highResolution: d?.highResolution ?? true,
                    minimalThinking: d?.minimalThinking ?? true,
                    temperature: d?.temperature ?? "0",
                    maxTokens: d?.maxTokens ?? 16000,
                    pautaFileId: d?.pautaFileId && lab.files.some((f) => f.id === d.pautaFileId) ? d.pautaFileId : "",
                    system: d?.system ?? lab.defaults.system,
                    prompt: d?.prompt ?? lab.defaults.prompt,
                    label: "",
                    notes: "",
                });
                setImportAssessment(lab.importable[0]?.id ?? "");
                // Desde Resultados se llega con ?exp=<id> para abrir ese experimento.
                const wanted = new URLSearchParams(window.location.search).get("exp");
                const first = lab.experiments.find((e) => e.id === wanted) ?? lab.experiments[0];
                if (first) void openDetail(first.id).catch(() => null);
            })
            .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : "No se pudo cargar el laboratorio"));
    }, [openDetail]);

    useEffect(() => {
        if (config) writeDraft(config);
    }, [config]);

    const fileRefs = useMemo(
        () => (data?.files ?? []).map((f) => ({ id: f.id, referenceText: f.referenceText, expectedValues: f.expectedValues })),
        [data],
    );
    const detailSummary = useMemo(() => (detail ? summarizeExperiment(detail.runs, fileRefs) : null), [detail, fileRefs]);

    if (loadError) return <div className="alert alert-danger">{loadError}</div>;
    if (!data || !config) {
        return (
            <div className="text-secondary small d-flex align-items-center gap-2">
                <span className="spinner-border spinner-border-sm" role="status" /> Cargando…
            </div>
        );
    }

    const update = (patch: Partial<Config>) => setConfig((c) => (c ? { ...c, ...patch } : c));
    const exams = data.files.filter((f) => f.kind === "examen");
    const pautas = data.files.filter((f) => f.kind === "pauta");
    const selectedExams = exams.filter((f) => selected.has(f.id));
    const promptIsDefault = config.prompt.trim() === data.defaults.prompt.trim() && config.system.trim() === data.defaults.system.trim();
    const modelOption = data.models.find((m) => m.id === config.model);
    const totalCalls = selectedExams.length * config.runsPerFile;
    const busy = !!running || !!uploading;

    function toggle(id: string) {
        setSelected((s) => {
            const next = new Set(s);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    async function onUpload(list: FileList | null) {
        const files = Array.from(list ?? []);
        if (files.length === 0) return;
        setMessage(null);
        setUploading({ done: 0, total: files.length, errors: [] });
        const errors: string[] = [];
        for (let i = 0; i < files.length; i++) {
            try {
                await uploadLabFile(files[i], uploadKind);
            } catch (e) {
                errors.push(`${files[i].name}: ${e instanceof Error ? e.message : "error"}`);
            }
            setUploading({ done: i + 1, total: files.length, errors });
        }
        const before = new Set(data?.files.map((f) => f.id));
        const lab = await reload();
        // Los exámenes recién subidos quedan elegidos para el próximo experimento.
        if (uploadKind === "examen") setSelected((s) => new Set([...s, ...lab.files.filter((f) => !before.has(f.id)).map((f) => f.id)]));
        setUploading(null);
        if (fileInput.current) fileInput.current.value = "";
        setMessage(errors.length
            ? { kind: "warning", text: `Se subieron ${files.length - errors.length} de ${files.length}. ${errors.join(" · ")}` }
            : { kind: "success", text: `${files.length} ${files.length === 1 ? "archivo subido" : "archivos subidos"}.` });
    }

    async function onImport() {
        try {
            const r = await api<{ imported: number; skipped: number }>(
                "/api/admin/transcription-lab/files",
                json("POST", { action: "import", submissionIds: [...importSelected] }),
            );
            await reload();
            setImportSelected(new Set());
            setMessage({ kind: "success", text: `${r.imported} importadas${r.skipped ? ` (${r.skipped} ya estaban)` : ""}. Las que tenían transcripción guardada la traen como referencia.` });
        } catch (e) {
            setMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo importar" });
        }
    }

    async function saveFile(id: string, patch: Partial<LabFile>) {
        try {
            await api(`/api/admin/transcription-lab/files/${id}`, json("PATCH", patch));
            await reload();
            setEditingFile(null);
        } catch (e) {
            setMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo guardar" });
        }
    }

    async function deleteFile(f: LabFile) {
        if (!window.confirm(`¿Borrar "${f.name}" del laboratorio?${f.imported ? "" : " También se borra el PDF del almacenamiento."} Las corridas que lo usaron se conservan.`)) return;
        await api(`/api/admin/transcription-lab/files/${f.id}`, { method: "DELETE" }).catch(() => null);
        setSelected((s) => { const n = new Set(s); n.delete(f.id); return n; });
        await reload();
    }

    async function run() {
        if (!config || selectedExams.length === 0) return;
        setMessage(null);
        try {
            const { experiment } = await api<{ experiment: { id: string } }>(
                "/api/admin/transcription-lab/experiments",
                json("POST", {
                    ...config,
                    temperature: config.temperature.trim() === "" ? null : Number(config.temperature),
                    pautaFileId: config.pautaFileId || null,
                }),
            );
            const errors: string[] = [];
            for (let i = 0; i < selectedExams.length; i++) {
                setRunning({ done: i, total: selectedExams.length, current: selectedExams[i].name });
                try {
                    await api(`/api/admin/transcription-lab/experiments/${experiment.id}/run`, json("POST", { fileId: selectedExams[i].id }));
                } catch (e) {
                    errors.push(`${selectedExams[i].name}: ${e instanceof Error ? e.message : "error"}`);
                }
                await openDetail(experiment.id);
            }
            await reload();
            update({ label: "", notes: "" });
            if (errors.length) setMessage({ kind: "warning", text: errors.join(" · ") });
        } catch (e) {
            setMessage({ kind: "danger", text: e instanceof Error ? e.message : "No se pudo correr el experimento" });
        } finally {
            setRunning(null);
        }
    }

    async function renameDetail() {
        if (!detail) return;
        const label = window.prompt("Nombre del experimento", detail.label);
        if (!label?.trim()) return;
        await api(`/api/admin/transcription-lab/experiments/${detail.id}`, json("PATCH", { label }));
        await Promise.all([reload(), openDetail(detail.id)]);
    }

    async function deleteDetail() {
        if (!detail || !window.confirm(`¿Borrar "${detail.label}" y sus ${detail.runs.length} corridas?`)) return;
        await api(`/api/admin/transcription-lab/experiments/${detail.id}`, { method: "DELETE" });
        setDetail(null);
        await reload();
    }

    function loadConfig(e: ExperimentRow) {
        update({
            model: e.model,
            runsPerFile: e.runsPerFile,
            highResolution: e.highResolution,
            minimalThinking: e.minimalThinking,
            temperature: e.temperature === null ? "" : String(e.temperature),
            maxTokens: e.maxTokens,
            pautaFileId: e.pautaFileId && data?.files.some((f) => f.id === e.pautaFileId) ? e.pautaFileId : "",
            system: e.system,
            prompt: e.prompt,
        });
        // Elige los archivos que usó el experimento, si siguen en el laboratorio.
        if (detail?.id === e.id) setSelected(new Set(detail.runs.map((r) => r.fileId).filter((x): x is string => !!x && data!.files.some((f) => f.id === x))));
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function exportDetail() {
        if (!detail) return;
        const blob = new Blob([JSON.stringify({ exportado: new Date().toISOString(), experimento: detail, resumen: detailSummary }, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `laboratorio-${detail.label.replace(/[^\w-]+/g, "_")}.json`;
        a.click();
        URL.revokeObjectURL(url);
    }

    const fileView: FileSummary | null = detailSummary?.files[detailFile] ?? detailSummary?.files[0] ?? null;
    const viewed = fileView?.okRuns[viewRun] ?? fileView?.okRuns[0] ?? null;
    const viewedFile = fileView?.fileId ? data.files.find((f) => f.id === fileView.fileId) : undefined;
    const reference = viewedFile?.referenceText?.trim() ? viewedFile.referenceText : null;
    const diffBase = reference ?? fileView?.okRuns[0]?.text ?? "";
    const importAssess = data.importable.find((a) => a.id === importAssessment);

    return (
        <div className="d-flex flex-column gap-3">
            {message && <div className={`alert alert-${message.kind} py-2 small mb-0`}>{message.text}</div>}

            {/* ── Archivos ─────────────────────────────────────────────── */}
            <div className="card border-0 shadow-sm">
                <div className="card-body d-flex flex-column gap-3">
                    <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap">
                        <div>
                            <h2 className="h6 fw-semibold mb-1 d-flex align-items-center gap-2"><FlaskConical size={16} /> Archivos del laboratorio</h2>
                            <p className="small text-secondary mb-0">
                                Elige con la casilla cuáles exámenes entran al próximo experimento.
                            </p>
                        </div>
                        <div className="d-flex gap-2 align-items-center flex-wrap">
                            <select className="form-select form-select-sm w-auto" value={uploadKind} onChange={(e) => setUploadKind(e.target.value as "examen" | "pauta")} aria-label="Tipo de archivo">
                                <option value="examen">Exámenes</option>
                                <option value="pauta">Pauta</option>
                            </select>
                            <input ref={fileInput} type="file" multiple accept="application/pdf,image/png,image/jpeg,image/webp" className="d-none" onChange={(e) => void onUpload(e.target.files)} />
                            <button type="button" className="btn btn-primary btn-sm d-flex align-items-center gap-1" disabled={busy} onClick={() => fileInput.current?.click()}>
                                {uploading ? <span className="spinner-border spinner-border-sm" role="status" /> : <FileUp size={14} />}
                                {uploading ? `Subiendo ${uploading.done}/${uploading.total}…` : "Subir PDF (varios)"}
                            </button>
                            <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" onClick={() => setShowImport((v) => !v)}>
                                <Import size={14} /> Importar desde entregas
                            </button>
                        </div>
                    </div>

                    {showImport && (
                        <div className="border rounded-3 p-2 bg-light">
                            {data.importable.length === 0 ? (
                                <p className="small text-secondary mb-0">No hay entregas con archivo.</p>
                            ) : (
                                <>
                                    <div className="d-flex gap-2 align-items-center flex-wrap mb-2">
                                        <select className="form-select form-select-sm w-auto" value={importAssessment} onChange={(e) => { setImportAssessment(e.target.value); setImportSelected(new Set()); }}>
                                            {data.importable.map((a) => <option key={a.id} value={a.id}>{a.title} — {a.course}</option>)}
                                        </select>
                                        <button type="button" className="btn btn-link btn-sm p-0" onClick={() => setImportSelected(new Set(importAssess?.submissions.filter((s) => !s.imported).map((s) => s.id)))}>Elegir todas</button>
                                        <button type="button" className="btn btn-primary btn-sm" disabled={importSelected.size === 0} onClick={() => void onImport()}>Importar {importSelected.size || ""}</button>
                                    </div>
                                    <div className="d-flex flex-wrap gap-3 small">
                                        {importAssess?.submissions.map((s) => (
                                            <label key={s.id} className={`form-check mb-0 ${s.imported ? "text-secondary" : ""}`}>
                                                <input type="checkbox" className="form-check-input" disabled={s.imported} checked={importSelected.has(s.id)}
                                                    onChange={() => setImportSelected((set) => { const n = new Set(set); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })} />
                                                <span className="form-check-label">{s.student}{s.imported ? " (ya importada)" : ""}</span>
                                            </label>
                                        ))}
                                    </div>
                                    <div className="form-text">Usa el mismo archivo de la entrega, sin copiarlo. La transcripción guardada de la entrega queda como referencia.</div>
                                </>
                            )}
                        </div>
                    )}

                    {data.files.length === 0 ? (
                        <p className="small text-secondary mb-0">Todavía no hay archivos. Sube uno o varios PDF, o impórtalos desde una entrega.</p>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-sm small align-middle mb-0">
                                <thead>
                                    <tr className="text-secondary">
                                        <th style={{ width: 32 }}>
                                            <input type="checkbox" className="form-check-input" aria-label="Elegir todos los exámenes"
                                                checked={exams.length > 0 && selectedExams.length === exams.length}
                                                onChange={(e) => setSelected(e.target.checked ? new Set(exams.map((f) => f.id)) : new Set())} />
                                        </th>
                                        <th>Archivo</th><th>Tipo</th><th className="text-end">Tamaño</th><th><Help k="reference">Referencia</Help></th><th><Help k="expected">Esperados</Help></th><th />
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.files.map((f) => (
                                        <Fragment key={f.id}>
                                            <tr>
                                                <td>{f.kind === "examen" && <input type="checkbox" className="form-check-input" checked={selected.has(f.id)} onChange={() => toggle(f.id)} aria-label={`Elegir ${f.name}`} />}</td>
                                                <td className="fw-medium">{f.name}{f.imported && <span className="badge bg-secondary-subtle text-secondary ms-1">importado</span>}</td>
                                                <td>
                                                    <select className="form-select form-select-sm py-0 w-auto" value={f.kind} onChange={(e) => void saveFile(f.id, { kind: e.target.value as "examen" | "pauta" })} aria-label="Tipo">
                                                        <option value="examen">Examen</option>
                                                        <option value="pauta">Pauta</option>
                                                    </select>
                                                </td>
                                                <td className="text-end">{kb(f.sizeBytes)}</td>
                                                <td>{f.referenceText ? <span className="text-success">✓ {f.referenceText.length.toLocaleString("es-CL")} car.</span> : <span className="text-secondary">—</span>}</td>
                                                <td>{f.expectedValues ? f.expectedValues.split("\n").filter((l) => l.trim()).length : <span className="text-secondary">—</span>}</td>
                                                <td className="text-end text-nowrap">
                                                    <a className="btn btn-link btn-sm p-0 me-2" href={f.fileUrl} target="_blank" rel="noreferrer" title="Ver el archivo"><ExternalLink size={13} /></a>
                                                    {f.kind === "examen" && (
                                                        <button type="button" className="btn btn-link btn-sm p-0 me-2" title="Referencia y valores esperados"
                                                            onClick={() => { setEditingFile(editingFile === f.id ? null : f.id); setFileDraft({ referenceText: f.referenceText ?? "", expectedValues: f.expectedValues ?? "" }); }}>
                                                            <Pencil size={13} />
                                                        </button>
                                                    )}
                                                    <button type="button" className="btn btn-link btn-sm p-0 text-danger" title="Borrar" onClick={() => void deleteFile(f)}><Trash2 size={13} /></button>
                                                </td>
                                            </tr>
                                            {editingFile === f.id && (
                                                <tr>
                                                    <td />
                                                    <td colSpan={6}>
                                                        <div className="row g-2 py-1">
                                                            <div className="col-12 col-lg-8">
                                                                <label className="form-label small fw-medium mb-1">Transcripción de referencia (verificada a mano contra el PDF)</label>
                                                                <textarea className="form-control font-monospace small" rows={6} value={fileDraft.referenceText} onChange={(e) => setFileDraft((d) => ({ ...d, referenceText: e.target.value }))} />
                                                            </div>
                                                            <div className="col-12 col-lg-4">
                                                                <label className="form-label small fw-medium mb-1">Valores esperados (uno por línea)</label>
                                                                <textarea className="form-control font-monospace small" rows={6} placeholder={"x = 3/2\n[1 0 -1]"} value={fileDraft.expectedValues} onChange={(e) => setFileDraft((d) => ({ ...d, expectedValues: e.target.value }))} />
                                                                <div className="form-text">Resultados que deciden el puntaje; se buscan sin espacios y con la notación normalizada.</div>
                                                            </div>
                                                            <div className="col-12 d-flex justify-content-end gap-2">
                                                                <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setEditingFile(null)}>Cancelar</button>
                                                                <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveFile(f.id, fileDraft)}>Guardar</button>
                                                            </div>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </Fragment>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {/* ── Configuración y prompt ───────────────────────────────── */}
            <div className="row g-3">
                <div className="col-12 col-xl-4">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body d-flex flex-column gap-3">
                            <h2 className="h6 fw-semibold mb-0">Modelo y parámetros</h2>
                            <div>
                                <label className="form-label small fw-medium mb-1" htmlFor="lab-model">Modelo</label>
                                <select id="lab-model" className="form-select form-select-sm" value={config.model} onChange={(e) => update({ model: e.target.value })}>
                                    {data.models.map((m) => (
                                        <option key={m.id} value={m.id} disabled={!m.available}>
                                            {m.label} ({m.provider}){m.id === data.defaults.model ? " · producción" : ""}{m.available ? "" : " · sin clave"}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="row g-2">
                                <div className="col-4">
                                    <label className="form-label small fw-medium mb-1" htmlFor="lab-runs">Corridas por archivo</label>
                                    <input id="lab-runs" type="number" min={1} max={5} className="form-control form-control-sm" value={config.runsPerFile}
                                        onChange={(e) => update({ runsPerFile: Math.min(5, Math.max(1, Number(e.target.value) || 1)) })} />
                                </div>
                                <div className="col-4">
                                    <label className="form-label small fw-medium mb-1" htmlFor="lab-temp">Temperatura</label>
                                    <input id="lab-temp" type="text" inputMode="decimal" placeholder="por defecto" className="form-control form-control-sm" value={config.temperature} onChange={(e) => update({ temperature: e.target.value })} />
                                </div>
                                <div className="col-4">
                                    <label className="form-label small fw-medium mb-1" htmlFor="lab-max">Máx. tokens</label>
                                    <input id="lab-max" type="number" min={1000} max={32000} step={1000} className="form-control form-control-sm" value={config.maxTokens} onChange={(e) => update({ maxTokens: Number(e.target.value) || 16000 })} />
                                </div>
                            </div>
                            <div className="d-flex flex-column gap-1 small">
                                <div className="form-check">
                                    <input id="lab-hr" type="checkbox" className="form-check-input" checked={config.highResolution} onChange={(e) => update({ highResolution: e.target.checked })} />
                                    <label className="form-check-label" htmlFor="lab-hr">Resolución alta (solo Gemini)</label>
                                </div>
                                <div className="form-check">
                                    <input id="lab-min" type="checkbox" className="form-check-input" checked={config.minimalThinking} onChange={(e) => update({ minimalThinking: e.target.checked })} />
                                    <label className="form-check-label" htmlFor="lab-min">Razonamiento mínimo</label>
                                </div>
                            </div>
                            <div>
                                <label className="form-label small fw-medium mb-1" htmlFor="lab-pauta">Pauta como contexto</label>
                                <select id="lab-pauta" className="form-select form-select-sm" value={config.pautaFileId} onChange={(e) => update({ pautaFileId: e.target.value })}>
                                    <option value="">Sin pauta (como en producción)</option>
                                    {pautas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                                </select>
                                {pautas.length === 0 && <div className="form-text">Sube un archivo como &quot;Pauta&quot; para poder enviarlo.</div>}
                            </div>
                            <div>
                                <label className="form-label small fw-medium mb-1" htmlFor="lab-label">Nombre del experimento</label>
                                <input id="lab-label" className="form-control form-control-sm" placeholder="Se genera solo si lo dejas vacío" value={config.label} onChange={(e) => update({ label: e.target.value })} />
                            </div>
                            <div>
                                <label className="form-label small fw-medium mb-1" htmlFor="lab-notes">Notas</label>
                                <textarea id="lab-notes" className="form-control form-control-sm" rows={2} placeholder="Qué se cambió y por qué" value={config.notes} onChange={(e) => update({ notes: e.target.value })} />
                            </div>
                            <div className="small text-secondary">
                                En producción: {data.models.find((m) => m.id === data.defaults.model)?.label ?? data.defaults.model}, temperatura 0, resolución alta, razonamiento mínimo, sin pauta. Cada corrida cuesta como una transcripción real (≈ US$ 0,01–0,02 con Gemini Flash).
                            </div>
                        </div>
                    </div>
                </div>

                <div className="col-12 col-xl-8">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body d-flex flex-column gap-2">
                            <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap">
                                <h2 className="h6 fw-semibold mb-0">
                                    Prompt {promptIsDefault ? <span className="badge bg-secondary-subtle text-secondary ms-1">de producción</span> : <span className="badge bg-warning-subtle text-warning-emphasis ms-1">editado</span>}
                                </h2>
                                <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" disabled={promptIsDefault} onClick={() => update({ system: data.defaults.system, prompt: data.defaults.prompt })}>
                                    <RotateCcw size={13} /> Volver al de producción
                                </button>
                            </div>
                            <label className="form-label small fw-medium mb-0" htmlFor="lab-system">Instrucción de sistema</label>
                            <textarea id="lab-system" className="form-control font-monospace small" rows={3} value={config.system} onChange={(e) => update({ system: e.target.value })} />
                            <label className="form-label small fw-medium mb-0" htmlFor="lab-prompt">Instrucciones (van después del examen)</label>
                            <textarea id="lab-prompt" className="form-control font-monospace small flex-grow-1" rows={14} value={config.prompt} onChange={(e) => update({ prompt: e.target.value })} />
                            <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap">
                                <span className="small text-secondary">
                                    {selectedExams.length === 0
                                        ? "Elige al menos un examen en la lista de archivos."
                                        : `${selectedExams.length} ${selectedExams.length === 1 ? "examen" : "exámenes"} × ${config.runsPerFile} = ${totalCalls} ${totalCalls === 1 ? "llamada" : "llamadas"} al modelo.`}
                                </span>
                                <button type="button" className="btn btn-primary d-flex align-items-center gap-2" disabled={busy || selectedExams.length === 0 || !config.prompt.trim() || !modelOption?.available} onClick={() => void run()}>
                                    {running ? <span className="spinner-border spinner-border-sm" role="status" /> : <Play size={15} />}
                                    {running ? `Archivo ${running.done + 1} de ${running.total}: ${running.current}` : "Correr experimento"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* ── Experimentos guardados ───────────────────────────────── */}
            {data.experiments.length > 0 && (
                <div className="card border-0 shadow-sm">
                    <div className="card-body">
                        <h2 className="h6 fw-semibold mb-1">Experimentos ({data.experiments.length})</h2>
                        <p className="small text-secondary mb-2">Guardados en la base, con todas sus corridas. Las métricas usan la referencia y los valores esperados actuales de cada archivo.</p>
                        <div className="table-responsive">
                            <table className="table table-sm table-hover small align-middle mb-0">
                                <thead>
                                    <tr className="text-secondary">
                                        <th>Experimento</th><th>Fecha</th><th className="text-end"><Help k="files">Archivos</Help></th><th className="text-end"><Help k="runs">Corridas</Help></th><th className="text-end"><Help k="agreement">Acuerdo</Help></th>
                                        <th className="text-end"><Help k="unstable">Inestables</Help></th><th className="text-end"><Help k="reference">vs. referencia</Help></th><th className="text-end"><Help k="expected">Esperados</Help></th>
                                        <th className="text-end"><Help k="marks">[dudoso]+[ilegible]</Help></th><th className="text-end"><Help k="tokensIn">Tokens entrada</Help></th><th className="text-end"><Help k="tokensOut">Tokens salida</Help></th>
                                        <th className="text-end"><Help k="cost">Costo total</Help></th><th className="text-end"><Help k="time">Tiempo</Help></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.experiments.map((e) => (
                                        <tr key={e.id} className={e.id === detail?.id ? "table-active" : ""} role="button" onClick={() => void openDetail(e.id)}>
                                            <td>
                                                <div className="fw-medium">{e.label}</div>
                                                {e.notes && <div className="text-secondary text-truncate" style={{ maxWidth: 320 }}>{e.notes}</div>}
                                            </td>
                                            <td className="text-secondary text-nowrap">{new Date(e.createdAt).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" })}</td>
                                            <td className="text-end">{e.fileCount}</td>
                                            <td className="text-end">{e.summary.okRuns}{e.summary.failed ? <span className="text-danger"> (+{e.summary.failed})</span> : ""}</td>
                                            <td className="text-end">{pct(e.summary.agreementNumbers)}</td>
                                            <td className="text-end">{e.summary.unstableTotal ?? "—"}</td>
                                            <td className="text-end">{pct(e.summary.referenceNumbers)}</td>
                                            <td className="text-end">{e.summary.expectedTotal ? `${e.summary.expectedFound}/${e.summary.expectedTotal}` : "—"}</td>
                                            <td className="text-end">{e.summary.marksMean === null ? "—" : e.summary.marksMean.toFixed(1)}</td>
                                            <td className="text-end">{tok(e.summary.promptTokens)}</td>
                                            <td className="text-end">{tok(e.summary.completionTokens)}</td>
                                            <td className="text-end">{usd(e.summary.costTotal)}</td>
                                            <td className="text-end">{e.summary.secondsMean === null ? "—" : `${e.summary.secondsMean.toFixed(0)} s`}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Detalle del experimento ──────────────────────────────── */}
            {detail && detailSummary && (
                <div className="card border-0 shadow-sm">
                    <div className="card-body d-flex flex-column gap-3">
                        <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap">
                            <div>
                                <h2 className="h6 fw-semibold mb-0">{detail.label}</h2>
                                <div className="small text-secondary">
                                    {new Date(detail.createdAt).toLocaleString("es-CL")} · {data.models.find((m) => m.id === detail.model)?.label ?? detail.model}
                                    {" · "}{detail.runsPerFile} por archivo · temperatura {detail.temperature ?? "por defecto"}
                                    {detail.highResolution ? " · resolución alta" : ""}{detail.minimalThinking ? " · razonamiento mínimo" : ""}
                                    {detail.pautaFileId ? " · con pauta" : ""}{detail.promptIsDefault ? " · prompt de producción" : " · prompt editado"}
                                </div>
                                {detail.notes && <div className="small mt-1">{detail.notes}</div>}
                            </div>
                            <div className="d-flex gap-2 flex-wrap">
                                <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => loadConfig(detail)}>Cargar su configuración</button>
                                <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" onClick={() => void renameDetail()}><Pencil size={13} /> Renombrar</button>
                                <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" onClick={exportDetail}><Download size={13} /> JSON</button>
                                <button type="button" className="btn btn-outline-danger btn-sm d-flex align-items-center gap-1" disabled={busy} onClick={() => void deleteDetail()}><Trash2 size={13} /> Borrar</button>
                            </div>
                        </div>

                        <div className="row g-2">
                            <Metric help="agreement" label="Acuerdo entre corridas" value={pct(detailSummary.agreementNumbers)} hint={detailSummary.agreementLines === null ? "requiere 2 corridas o más" : `números · líneas ${pct(detailSummary.agreementLines)}`} />
                            <Metric help="unstable" label="Números inestables" value={detailSummary.unstableTotal === null ? "—" : String(detailSummary.unstableTotal)} hint="cambian entre corridas, suma de archivos" />
                            <Metric help="reference" label="Similitud con la referencia" value={pct(detailSummary.referenceNumbers)} hint={detailSummary.referenceNumbers === null ? "ningún archivo tiene referencia" : `números · líneas ${pct(detailSummary.referenceLines)}`} />
                            <Metric help="expected" label="Valores esperados" value={detailSummary.expectedTotal ? `${detailSummary.expectedFound}/${detailSummary.expectedTotal}` : "—"} hint={detailSummary.expectedTotal ? pct(detailSummary.expectedFound / detailSummary.expectedTotal) : "sin valores"} />
                            <Metric help="tokens" label="Tokens entrada / salida" value={`${tok(detailSummary.promptTokens)} / ${tok(detailSummary.completionTokens)}`}
                                hint={detailSummary.totalRuns ? `por corrida: ${tok(Math.round(detailSummary.promptTokens / detailSummary.totalRuns))} / ${tok(Math.round(detailSummary.completionTokens / detailSummary.totalRuns))}` : undefined} />
                            <Metric help="cost" label="Costo" value={usd(detailSummary.costTotal)} hint={`${usd(detailSummary.costPerRun)} por corrida`} />
                            <Metric help="time" label="Tiempo" value={detailSummary.secondsMean === null ? "—" : `${detailSummary.secondsMean.toFixed(0)} s`} hint="promedio por corrida" />
                        </div>

                        <div className="table-responsive">
                            <table className="table table-sm table-hover small align-middle mb-0">
                                <thead>
                                    <tr className="text-secondary">
                                        <th>Archivo</th><th className="text-end"><Help k="runs">Corridas</Help></th><th className="text-end"><Help k="agreement">Acuerdo</Help></th><th className="text-end"><Help k="unstable">Inestables</Help></th>
                                        <th className="text-end"><Help k="reference">vs. referencia</Help></th><th className="text-end"><Help k="expected">Esperados</Help></th><th className="text-end"><Help k="marks">[dudoso]+[ilegible]</Help></th>
                                        <th className="text-end"><Help k="tokensIn">Tokens entrada</Help></th><th className="text-end"><Help k="tokensOut">Tokens salida</Help></th><th className="text-end"><Help k="cost">Costo</Help></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {detailSummary.files.map((f, k) => {
                                        const exp = f.expected ? `${f.expected.reduce((n, e) => n + e.found, 0)}/${f.expected.reduce((n, e) => n + e.total, 0)}` : "—";
                                        return (
                                            <tr key={f.fileId ?? f.fileName} className={k === detailFile ? "table-active" : ""} role="button" onClick={() => { setDetailFile(k); setViewRun(0); }}>
                                                <td className="fw-medium">{f.fileName}{!f.fileId && <span className="badge bg-secondary-subtle text-secondary ms-1">borrado</span>}</td>
                                                <td className="text-end">{f.okRuns.length}{f.failed ? <span className="text-danger"> (+{f.failed} fallidas)</span> : ""}</td>
                                                <td className="text-end">{pct(f.agreement?.numbers)}</td>
                                                <td className="text-end">{f.okRuns.length > 1 ? f.unstable.length : "—"}</td>
                                                <td className="text-end">{f.reference ? pct(mean(f.reference.map((r) => r.numbers))) : "—"}</td>
                                                <td className="text-end">{exp}</td>
                                                <td className="text-end">{mean(f.stats.map((s) => s.dudoso + s.ilegible))?.toFixed(1) ?? "—"}</td>
                                                <td className="text-end">{tok(f.runs.reduce((n, r) => n + r.promptTokens, 0))}</td>
                                                <td className="text-end">{tok(f.runs.reduce((n, r) => n + r.completionTokens, 0))}</td>
                                                <td className="text-end">{usd(f.runs.reduce((n, r) => n + (r.costUsd ?? 0), 0))}</td>
                                            </tr>
                                        );
                                    })}
                                    {running && (
                                        <tr><td colSpan={10} className="text-secondary"><span className="spinner-border spinner-border-sm me-2" role="status" />Transcribiendo {running.current}…</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {fileView && (
                            <div className="border-top pt-3 d-flex flex-column gap-3">
                                <h3 className="h6 fw-semibold mb-0">{fileView.fileName}</h3>
                                <div className="table-responsive">
                                    <table className="table table-sm small align-middle mb-0">
                                        <thead>
                                            <tr className="text-secondary">
                                                <th>Corrida</th><th className="text-end"><Help k="chars">Caracteres</Help></th><th className="text-end"><Help k="pages">Páginas</Help></th><th className="text-end"><Help k="numbers">Números</Help></th>
                                                <th className="text-end"><Help k="matrixRows">Filas de matriz</Help></th><th className="text-end"><Help k="marks">[dudoso]</Help></th><th className="text-end"><Help k="marks">[ilegible]</Help></th><th className="text-end"><Help k="tachado">[tachado]</Help></th>
                                                <th className="text-end"><Help k="resultadoFinal">Resultado final</Help></th><th className="text-end"><Help k="reference">vs. referencia</Help></th><th className="text-end"><Help k="expected">Esperados</Help></th>
                                                <th className="text-end"><Help k="tokensIn">Entrada</Help></th><th className="text-end"><Help k="tokensOut">Salida</Help></th><th className="text-end"><Help k="cost">Costo</Help></th><th className="text-end"><Help k="time">Tiempo</Help></th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {fileView.runs.map((r) => {
                                                const k = fileView.okRuns.findIndex((o) => o.id === r.id);
                                                if (k < 0) {
                                                    return (
                                                        <tr key={r.id} className="table-danger">
                                                            <td>{r.runIndex}</td><td colSpan={14}>{r.status === "truncado" ? "Cortada" : "Falló"}: {r.errorMessage}</td>
                                                        </tr>
                                                    );
                                                }
                                                const s = fileView.stats[k];
                                                const ref = fileView.reference?.[k];
                                                const exp = fileView.expected?.[k];
                                                return (
                                                    <tr key={r.id} className={k === viewRun ? "table-active" : ""} role="button" onClick={() => setViewRun(k)}>
                                                        <td>{r.runIndex}</td>
                                                        <td className="text-end">{s.chars.toLocaleString("es-CL")}</td>
                                                        <td className="text-end">{s.pages}</td>
                                                        <td className="text-end">{s.numbers}</td>
                                                        <td className="text-end">{s.matrixRows}</td>
                                                        <td className="text-end">{s.dudoso}</td>
                                                        <td className="text-end">{s.ilegible}</td>
                                                        <td className="text-end">{s.tachado}</td>
                                                        <td className="text-end">{s.resultadoFinal}</td>
                                                        <td className="text-end">{ref ? `${pct(ref.numbers)} · ${pct(ref.lines)}` : "—"}</td>
                                                        <td className="text-end">{exp ? `${exp.found}/${exp.total}` : "—"}</td>
                                                        <td className="text-end">{r.promptTokens.toLocaleString("es-CL")}</td>
                                                        <td className="text-end">{r.completionTokens.toLocaleString("es-CL")}</td>
                                                        <td className="text-end">{usd(r.costUsd)}</td>
                                                        <td className="text-end">{r.seconds.toFixed(0)} s</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                    <div className="form-text">&quot;vs. referencia&quot;: coincidencia de números · de líneas. Haz clic en una corrida para ver su texto.</div>
                                </div>

                                {fileView.expectedValues.length > 0 && fileView.okRuns.length > 0 && (
                                    <div>
                                        <h4 className="small fw-semibold mb-1">Valores esperados por corrida</h4>
                                        <div className="table-responsive">
                                            <table className="table table-sm small mb-0">
                                                <thead><tr className="text-secondary"><th>Valor</th>{fileView.okRuns.map((r) => <th key={r.id} className="text-center">{r.runIndex}</th>)}</tr></thead>
                                                <tbody>
                                                    {fileView.expectedValues.map((v, vi) => (
                                                        <tr key={`${vi}-${v}`}>
                                                            <td className="font-monospace">{v}</td>
                                                            {fileView.okRuns.map((r) => {
                                                                const found = expectedHits(r.text, [v])[0]?.found;
                                                                return <td key={r.id} className={`text-center ${found ? "text-success" : "text-danger"}`}>{found ? "✓" : "✗"}</td>;
                                                            })}
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                )}

                                {fileView.unstable.length > 0 && (
                                    <div>
                                        <h4 className="small fw-semibold mb-1">Números que cambian entre corridas</h4>
                                        <p className="small text-secondary mb-1">Veces que aparece cada número en las corridas, en orden. Son las lecturas que conviene revisar en el PDF.</p>
                                        <div className="d-flex flex-wrap gap-1">
                                            {fileView.unstable.slice(0, 60).map((u) => (
                                                <span key={u.value} className="badge bg-warning-subtle text-warning-emphasis font-monospace fw-normal">{u.value} <span className="text-secondary">({u.perRun.join("·")})</span></span>
                                            ))}
                                            {fileView.unstable.length > 60 && <span className="small text-secondary">y {fileView.unstable.length - 60} más</span>}
                                        </div>
                                    </div>
                                )}

                                {viewed && (
                                    <div>
                                        <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap mb-2">
                                            <ul className="nav nav-pills small">
                                                {fileView.okRuns.map((r, k) => (
                                                    <li key={r.id} className="nav-item">
                                                        <button type="button" className={`nav-link py-1 px-2 ${k === viewRun ? "active" : ""}`} onClick={() => setViewRun(k)}>Corrida {r.runIndex}</button>
                                                    </li>
                                                ))}
                                            </ul>
                                            <div className="d-flex align-items-center gap-3">
                                                {viewMode === "diferencia" && (
                                                    <div className="form-check small mb-0">
                                                        <input id="lab-only" type="checkbox" className="form-check-input" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} />
                                                        <label className="form-check-label" htmlFor="lab-only">Solo cambios</label>
                                                    </div>
                                                )}
                                                <div className="btn-group btn-group-sm">
                                                    <button type="button" className={`btn ${viewMode === "texto" ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setViewMode("texto")}>Texto</button>
                                                    <button type="button" className={`btn ${viewMode === "diferencia" ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setViewMode("diferencia")}>
                                                        Diferencia con {reference ? "la referencia" : `la corrida ${fileView.okRuns[0].runIndex}`}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                        <pre className="bg-light rounded-2 p-2 mb-0 small text-body" style={{ maxHeight: 520, overflow: "auto", whiteSpace: "pre-wrap" }}>
                                            {viewMode === "texto" ? (
                                                <Highlighted text={viewed.text} />
                                            ) : (
                                                diffLines(diffBase, viewed.text, onlyChanges).map((op, i) => op.kind === "gap" ? (
                                                    <div key={i} className="text-secondary">  ⋯ {op.text}</div>
                                                ) : (
                                                    <div key={i} className={op.kind === "added" ? "bg-success-subtle" : op.kind === "removed" ? "bg-danger-subtle text-decoration-line-through" : ""}>
                                                        {op.kind === "added" ? "+ " : op.kind === "removed" ? "− " : "  "}{op.text || " "}
                                                    </div>
                                                ))
                                            )}
                                        </pre>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
