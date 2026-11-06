"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ExperimentSummary, FileMetrics } from "@/lib/transcriptionLab";
import { Help, type MetricKey } from "@/components/MetricHelp";

// 06-nov-2026: resultados del laboratorio de transcripción. Lee todos los
// experimentos (sin textos) de /api/admin/transcription-lab/results y muestra:
// la evolución de las métricas de un experimento a otro, la comparación por
// modelo, la tabla de todos los experimentos (ordenable) y una matriz examen ×
// experimento para ver qué exámenes cuestan más.
//
// Colores: los tres primeros del orden categórico validado (azul, naranja,
// aqua; el aqua queda bajo 3:1 sobre blanco, por eso los gráficos van con
// leyenda y tooltip y los mismos números están en las tablas). La matriz usa
// una sola escala azul de claro a oscuro.

type Experiment = {
    id: string;
    number: number;
    label: string;
    notes: string | null;
    model: string;
    modelLabel: string;
    createdAt: string;
    promptIsDefault: boolean;
    promptChars: number;
    runsPerFile: number;
    temperature: number | null;
    highResolution: boolean;
    minimalThinking: boolean;
    withPauta: boolean;
    summary: Omit<ExperimentSummary, "files">;
    files: FileMetrics[];
};

const SERIES = { agreement: "#2a78d6", reference: "#eb6834", expected: "#1baf7a" } as const;
const RAMP = ["#cde2fb", "#b7d3f6", "#9ec5f4", "#86b6ef", "#6da7ec", "#5598e7", "#3987e5", "#2a78d6", "#256abf", "#1c5cab"];
const GRID = "#e1e0d9";
const AXIS = { fontSize: 11, fill: "#898781" };

const pct = (x: number | null | undefined) =>
    x === null || x === undefined ? "—" : `${(Math.floor(x * 1000) / 10).toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
const usd = (x: number | null | undefined) => (x === null || x === undefined ? "—" : `US$ ${x.toFixed(4)}`);
const tok = (n: number) => n.toLocaleString("es-CL");
const num1 = (x: number | null | undefined) => (x === null || x === undefined ? "—" : x.toLocaleString("es-CL", { maximumFractionDigits: 1 }));
const mean = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x !== null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const expectedPct = (s: Experiment["summary"]) => (s.expectedTotal ? s.expectedFound / s.expectedTotal : null);

type SortKey = "number" | "agreement" | "unstable" | "reference" | "expected" | "marks" | "cost" | "seconds";
// true = más alto es mejor; false = más bajo es mejor.
const HIGHER_IS_BETTER: Record<Exclude<SortKey, "number">, boolean> = {
    agreement: true, unstable: false, reference: true, expected: true, marks: false, cost: false, seconds: false,
};

const SORT_HELP: Record<Exclude<SortKey, "number">, MetricKey> = {
    agreement: "agreement", unstable: "unstable", reference: "reference", expected: "expected", marks: "marks", cost: "cost", seconds: "time",
};

function sortValue(e: Experiment, key: SortKey): number | null {
    switch (key) {
        case "number": return e.number;
        case "agreement": return e.summary.agreementNumbers;
        case "unstable": return e.summary.unstableTotal;
        case "reference": return e.summary.referenceNumbers;
        case "expected": return expectedPct(e.summary);
        case "marks": return e.summary.marksMean;
        case "cost": return e.summary.costPerRun;
        case "seconds": return e.summary.secondsMean;
    }
}

type MatrixMetric = "reference" | "agreement" | "expected" | "marks";
const MATRIX_METRICS: { key: MatrixMetric; label: string; percent: boolean }[] = [
    { key: "reference", label: "Similitud con la referencia (números)", percent: true },
    { key: "agreement", label: "Acuerdo entre corridas (números)", percent: true },
    { key: "expected", label: "Valores esperados encontrados", percent: true },
    { key: "marks", label: "[dudoso]+[ilegible] por corrida", percent: false },
];
const matrixValue = (f: FileMetrics, m: MatrixMetric) =>
    m === "reference" ? f.referenceNumbers : m === "agreement" ? f.agreementNumbers : m === "expected" ? f.expectedPct : f.marksMean;

function Tile({ label, value, hint, help }: { label: string; value: string; hint?: string; help?: MetricKey }) {
    return (
        <div className="col-6 col-md-4 col-xl-2">
            <div className="card border-0 shadow-sm h-100">
                <div className="card-body p-3">
                    <div className="small text-secondary">{help ? <Help k={help}>{label}</Help> : label}</div>
                    <div className="fs-4 fw-semibold">{value}</div>
                    {hint && <div className="small text-secondary text-truncate" title={hint}>{hint}</div>}
                </div>
            </div>
        </div>
    );
}

type ChartRow = { x: string; label: string; model: string; agreement: number | null; reference: number | null; expected: number | null; marks: number | null; cost: number | null };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function EvolutionTooltip({ active, payload }: any) {
    if (!active || !payload?.length) return null;
    const row = payload[0].payload as ChartRow;
    const fmt = (v: number | null) => (v === null ? "—" : `${v.toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`);
    return (
        <div className="card border-0 shadow-sm p-2 small" style={{ minWidth: 220 }}>
            <div className="fw-semibold">{row.x} · {row.label}</div>
            <div className="text-secondary mb-1">{row.model}</div>
            {[
                ["agreement", "Acuerdo entre corridas", row.agreement],
                ["reference", "Similitud con la referencia", row.reference],
                ["expected", "Valores esperados", row.expected],
            ].map(([key, name, v]) => (
                <div key={key as string} className="d-flex justify-content-between gap-3">
                    <span><span className="d-inline-block rounded-circle me-1" style={{ width: 8, height: 8, background: SERIES[key as keyof typeof SERIES] }} />{name as string}</span>
                    <span className="fw-medium">{fmt(v as number | null)}</span>
                </div>
            ))}
        </div>
    );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function BarTooltip({ active, payload, unit }: any) {
    if (!active || !payload?.length) return null;
    const row = payload[0].payload as ChartRow;
    const v = payload[0].value as number;
    return (
        <div className="card border-0 shadow-sm p-2 small">
            <div className="fw-semibold">{row.x} · {row.label}</div>
            <div>{unit === "usd" ? usd(v) : `${num1(v)} por corrida`}</div>
        </div>
    );
}

export function LabResults() {
    const [experiments, setExperiments] = useState<Experiment[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [model, setModel] = useState("todos");
    const [sortKey, setSortKey] = useState<SortKey>("number");
    const [sortDesc, setSortDesc] = useState(true);
    const [matrixMetric, setMatrixMetric] = useState<MatrixMetric>("reference");

    useEffect(() => {
        fetch("/api/admin/transcription-lab/results")
            .then((r) => r.json())
            .then((d: { success: boolean; experiments?: Experiment[]; error?: string }) => {
                if (d.success && d.experiments) setExperiments(d.experiments);
                else setError(d.error ?? "No se pudieron cargar los resultados");
            })
            .catch(() => setError("No se pudieron cargar los resultados"));
    }, []);

    const withRuns = useMemo(() => (experiments ?? []).filter((e) => e.summary.okRuns > 0), [experiments]);
    const models = useMemo(() => [...new Map(withRuns.map((e) => [e.model, e.modelLabel])).entries()], [withRuns]);
    const shown = useMemo(() => withRuns.filter((e) => model === "todos" || e.model === model), [withRuns, model]);

    const chart: ChartRow[] = useMemo(() => shown.map((e) => ({
        x: `#${e.number}`,
        label: e.label,
        model: e.modelLabel,
        agreement: e.summary.agreementNumbers === null ? null : e.summary.agreementNumbers * 100,
        reference: e.summary.referenceNumbers === null ? null : e.summary.referenceNumbers * 100,
        expected: expectedPct(e.summary) === null ? null : expectedPct(e.summary)! * 100,
        marks: e.summary.marksMean,
        cost: e.summary.costPerRun,
    })), [shown]);

    const sorted = useMemo(() => {
        const list = [...shown];
        list.sort((a, b) => {
            const va = sortValue(a, sortKey);
            const vb = sortValue(b, sortKey);
            if (va === null && vb === null) return 0;
            if (va === null) return 1;
            if (vb === null) return -1;
            return sortDesc ? vb - va : va - vb;
        });
        return list;
    }, [shown, sortKey, sortDesc]);

    // Mejor valor de cada columna entre los experimentos mostrados.
    const best = useMemo(() => {
        const out: Partial<Record<SortKey, number>> = {};
        for (const key of Object.keys(HIGHER_IS_BETTER) as (keyof typeof HIGHER_IS_BETTER)[]) {
            const vals = shown.map((e) => sortValue(e, key)).filter((v): v is number => v !== null);
            if (vals.length > 1) out[key] = HIGHER_IS_BETTER[key] ? Math.max(...vals) : Math.min(...vals);
        }
        return out;
    }, [shown]);

    const byModel = useMemo(() => models.map(([id, label]) => {
        const es = withRuns.filter((e) => e.model === id);
        const found = es.reduce((n, e) => n + e.summary.expectedFound, 0);
        const total = es.reduce((n, e) => n + e.summary.expectedTotal, 0);
        return {
            id, label,
            experiments: es.length,
            runs: es.reduce((n, e) => n + e.summary.okRuns, 0),
            agreement: mean(es.map((e) => e.summary.agreementNumbers)),
            reference: mean(es.map((e) => e.summary.referenceNumbers)),
            expected: total ? found / total : null,
            marks: mean(es.map((e) => e.summary.marksMean)),
            cost: mean(es.map((e) => e.summary.costPerRun)),
            promptTokens: es.reduce((n, e) => n + e.summary.promptTokens, 0),
            completionTokens: es.reduce((n, e) => n + e.summary.completionTokens, 0),
            totalRuns: es.reduce((n, e) => n + e.summary.totalRuns, 0),
            seconds: mean(es.map((e) => e.summary.secondsMean)),
        };
    }), [models, withRuns]);

    const matrix = useMemo(() => {
        const rows = new Map<string, string>();
        for (const e of shown) for (const f of e.files) rows.set(f.key, f.fileName);
        const values = shown.flatMap((e) => e.files.map((f) => matrixValue(f, matrixMetric))).filter((v): v is number => v !== null);
        return {
            rows: [...rows.entries()].sort((a, b) => a[1].localeCompare(b[1], "es")),
            min: values.length ? Math.min(...values) : 0,
            max: values.length ? Math.max(...values) : 0,
        };
    }, [shown, matrixMetric]);

    if (error) return <div className="alert alert-danger">{error}</div>;
    if (!experiments) {
        return <div className="text-secondary small d-flex align-items-center gap-2"><span className="spinner-border spinner-border-sm" role="status" /> Cargando…</div>;
    }
    if (withRuns.length === 0) {
        return (
            <div className="card border-0 shadow-sm">
                <div className="card-body text-secondary">
                    Todavía no hay experimentos con corridas. Corre uno en <Link href="/admin/laboratorio">Experimentos</Link> y sus resultados aparecen acá.
                </div>
            </div>
        );
    }

    const bestOf = (key: "agreement" | "reference" | "expected") => {
        const list = shown.map((e) => ({ e, v: sortValue(e, key) })).filter((x): x is { e: Experiment; v: number } => x.v !== null);
        return list.length ? list.reduce((a, b) => (b.v > a.v ? b : a)) : null;
    };
    const bAgreement = bestOf("agreement");
    const bReference = bestOf("reference");
    const bExpected = bestOf("expected");
    const percentValues = chart.flatMap((r) => [r.agreement, r.reference, r.expected]).filter((v): v is number => v !== null);
    const yMin = percentValues.length ? Math.max(0, Math.floor((Math.min(...percentValues) - 2) / 5) * 5) : 0;
    const metricDef = MATRIX_METRICS.find((m) => m.key === matrixMetric)!;

    function cellStyle(v: number | null): React.CSSProperties {
        if (v === null) return {};
        const t = matrix.max > matrix.min ? (v - matrix.min) / (matrix.max - matrix.min) : 1;
        const idx = Math.round(t * (RAMP.length - 1));
        return { background: RAMP[idx], color: idx >= 7 ? "#ffffff" : "#0b0b0b" };
    }

    function header(key: SortKey, label: string, align = "text-end") {
        const activeSort = sortKey === key;
        return (
            <th className={`${align} text-nowrap`} aria-sort={activeSort ? (sortDesc ? "descending" : "ascending") : "none"}>
                <button type="button" className="btn btn-link p-0 border-0 text-reset text-decoration-none"
                    style={{ font: "inherit", letterSpacing: "inherit", textTransform: "inherit", verticalAlign: "baseline" }}
                    onClick={() => { if (activeSort) setSortDesc((d) => !d); else { setSortKey(key); setSortDesc(key === "number" ? true : HIGHER_IS_BETTER[key as keyof typeof HIGHER_IS_BETTER]); } }}>
                    {key === "number" ? label : <Help k={SORT_HELP[key]} focusable={false}>{label}</Help>}{activeSort ? (sortDesc ? " ↓" : " ↑") : ""}
                </button>
            </th>
        );
    }

    const cell = (key: SortKey, v: number | null, text: string) => (
        <td className={`text-end text-nowrap ${best[key] !== undefined && v === best[key] ? "fw-bold" : ""}`} title={best[key] !== undefined && v === best[key] ? "Mejor valor" : undefined}>
            {text}{best[key] !== undefined && v === best[key] ? " ★" : ""}
        </td>
    );

    return (
        <div className="d-flex flex-column gap-3">
            <div className="d-flex align-items-center gap-2 flex-wrap">
                <label className="small text-secondary" htmlFor="res-model">Modelo</label>
                <select id="res-model" className="form-select form-select-sm w-auto" style={{ minWidth: 200 }} value={model} onChange={(e) => setModel(e.target.value)}>
                    <option value="todos">Todos los modelos</option>
                    {models.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
                <span className="small text-secondary">
                    {shown.length} {shown.length === 1 ? "experimento" : "experimentos"} con corridas
                    {experiments.length > withRuns.length ? ` · ${experiments.length - withRuns.length} sin corridas no se muestran` : ""}
                </span>
            </div>

            <div className="row g-3">
                <Tile label="Experimentos" value={String(shown.length)} hint={`${shown.reduce((n, e) => n + e.files.length, 0)} archivos transcritos en total`} />
                <Tile help="runs" label="Corridas" value={shown.reduce((n, e) => n + e.summary.okRuns, 0).toLocaleString("es-CL")}
                    hint={`${shown.reduce((n, e) => n + e.summary.failed, 0)} fallidas o cortadas`} />
                <Tile help="cost" label="Costo total" value={usd(shown.reduce((n, e) => n + e.summary.costTotal, 0))}
                    hint={`tokens: ${tok(shown.reduce((n, e) => n + e.summary.promptTokens, 0))} entrada · ${tok(shown.reduce((n, e) => n + e.summary.completionTokens, 0))} salida`} />
                <Tile help="agreement" label="Mejor acuerdo" value={pct(bAgreement?.v)} hint={bAgreement ? `#${bAgreement.e.number} · ${bAgreement.e.label}` : "requiere 2 corridas por archivo"} />
                <Tile help="reference" label="Mejor vs. referencia" value={pct(bReference?.v)} hint={bReference ? `#${bReference.e.number} · ${bReference.e.label}` : "ningún archivo tiene referencia"} />
                <Tile help="expected" label="Mejor valores esperados" value={pct(bExpected?.v)} hint={bExpected ? `#${bExpected.e.number} · ${bExpected.e.label}` : "sin valores esperados"} />
            </div>

            <div className="card border-0 shadow-sm">
                <div className="card-body">
                    <h2 className="h6 fw-semibold mb-1">Evolución por experimento</h2>
                    <p className="small text-secondary mb-2">En orden cronológico. Más alto es mejor en las tres líneas. Un punto que falta es un experimento sin esa métrica (una sola corrida, sin referencia o sin valores esperados).</p>
                    <ResponsiveContainer width="100%" height={300}>
                        <LineChart data={chart} margin={{ top: 8, right: 16, left: -8, bottom: 0 }}>
                            <CartesianGrid vertical={false} stroke={GRID} />
                            <XAxis dataKey="x" padding={{ left: 24, right: 24 }} tick={AXIS} tickLine={false} axisLine={{ stroke: "#c3c2b7" }} />
                            <YAxis domain={[yMin, 100]} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${v} %`} />
                            <Tooltip content={<EvolutionTooltip />} cursor={{ stroke: "#c3c2b7" }} />
                            <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" />
                            <Line type="linear" dataKey="agreement" name="Acuerdo entre corridas" stroke={SERIES.agreement} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: "#ffffff", fill: SERIES.agreement }} activeDot={{ r: 6, strokeWidth: 2, stroke: "#ffffff" }} connectNulls />
                            <Line type="linear" dataKey="reference" name="Similitud con la referencia" stroke={SERIES.reference} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: "#ffffff", fill: SERIES.reference }} activeDot={{ r: 6, strokeWidth: 2, stroke: "#ffffff" }} connectNulls />
                            <Line type="linear" dataKey="expected" name="Valores esperados" stroke={SERIES.expected} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: "#ffffff", fill: SERIES.expected }} activeDot={{ r: 6, strokeWidth: 2, stroke: "#ffffff" }} connectNulls />
                        </LineChart>
                    </ResponsiveContainer>
                </div>
            </div>

            <div className="row g-3">
                <div className="col-12 col-lg-6">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <h2 className="h6 fw-semibold mb-1">[dudoso] + [ilegible] por corrida</h2>
                            <p className="small text-secondary mb-2">Lecturas que el modelo marcó como inseguras. Más bajo no siempre es mejor: un modelo que nunca duda puede estar inventando.</p>
                            <ResponsiveContainer width="100%" height={200}>
                                <BarChart data={chart} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                                    <CartesianGrid vertical={false} stroke={GRID} />
                                    <XAxis dataKey="x" tick={AXIS} tickLine={false} axisLine={{ stroke: "#c3c2b7" }} />
                                    <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
                                    <Tooltip content={<BarTooltip />} cursor={{ fill: "rgba(11,11,11,0.04)" }} />
                                    <Bar dataKey="marks" fill={SERIES.agreement} radius={[4, 4, 0, 0]} maxBarSize={36} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </div>
                </div>
                <div className="col-12 col-lg-6">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <h2 className="h6 fw-semibold mb-1">Costo por corrida (US$)</h2>
                            <p className="small text-secondary mb-2">Lo que cuesta transcribir un examen una vez con esa configuración.</p>
                            <ResponsiveContainer width="100%" height={200}>
                                <BarChart data={chart} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                                    <CartesianGrid vertical={false} stroke={GRID} />
                                    <XAxis dataKey="x" tick={AXIS} tickLine={false} axisLine={{ stroke: "#c3c2b7" }} />
                                    <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => v.toFixed(3)} />
                                    <Tooltip content={<BarTooltip unit="usd" />} cursor={{ fill: "rgba(11,11,11,0.04)" }} />
                                    <Bar dataKey="cost" fill={SERIES.agreement} radius={[4, 4, 0, 0]} maxBarSize={36} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </div>
                </div>
            </div>

            {byModel.length > 1 && (
                <div className="card border-0 shadow-sm">
                    <div className="card-body">
                        <h2 className="h6 fw-semibold mb-1">Por modelo</h2>
                        <p className="small text-secondary mb-2">Promedio de los experimentos de cada modelo, con cualquier prompt.</p>
                        <div className="table-responsive">
                            <table className="table table-sm small align-middle mb-0">
                                <thead>
                                    <tr className="text-secondary">
                                        <th>Modelo</th><th className="text-end">Experimentos</th><th className="text-end"><Help k="runs">Corridas</Help></th><th className="text-end"><Help k="agreement">Acuerdo</Help></th>
                                        <th className="text-end"><Help k="reference">vs. referencia</Help></th><th className="text-end"><Help k="expected">Esperados</Help></th><th className="text-end"><Help k="marks">[dudoso]+[ilegible]</Help></th>
                                        <th className="text-end"><Help k="tokensIn">Tokens entrada / corrida</Help></th><th className="text-end"><Help k="tokensOut">Tokens salida / corrida</Help></th>
                                        <th className="text-end"><Help k="cost">Costo por corrida</Help></th><th className="text-end"><Help k="time">Tiempo</Help></th>
                                    </tr>
                                </thead>
                                <tbody style={{ fontVariantNumeric: "tabular-nums" }}>
                                    {byModel.map((m) => (
                                        <tr key={m.id}>
                                            <td className="fw-medium">{m.label}</td>
                                            <td className="text-end">{m.experiments}</td>
                                            <td className="text-end">{m.runs}</td>
                                            <td className="text-end">{pct(m.agreement)}</td>
                                            <td className="text-end">{pct(m.reference)}</td>
                                            <td className="text-end">{pct(m.expected)}</td>
                                            <td className="text-end">{num1(m.marks)}</td>
                                            <td className="text-end">{m.totalRuns ? tok(Math.round(m.promptTokens / m.totalRuns)) : "—"}</td>
                                            <td className="text-end">{m.totalRuns ? tok(Math.round(m.completionTokens / m.totalRuns)) : "—"}</td>
                                            <td className="text-end">{usd(m.cost)}</td>
                                            <td className="text-end">{m.seconds === null ? "—" : `${m.seconds.toFixed(0)} s`}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            <div className="card border-0 shadow-sm">
                <div className="card-body">
                    <h2 className="h6 fw-semibold mb-1">Todos los experimentos</h2>
                    <p className="small text-secondary mb-2">Haz clic en un encabezado para ordenar; ★ marca el mejor valor de cada columna. El nombre abre el experimento con sus textos.</p>
                    <div className="table-responsive">
                        <table className="table table-sm table-hover small align-middle mb-0">
                            <thead>
                                <tr className="text-secondary">
                                    {header("number", "#", "text-start")}
                                    <th>Experimento</th><th>Configuración</th><th className="text-end"><Help k="files">Archivos</Help></th><th className="text-end"><Help k="runs">Corridas</Help></th>
                                    {header("agreement", "Acuerdo")}
                                    {header("unstable", "Inestables")}
                                    {header("reference", "vs. referencia")}
                                    {header("expected", "Esperados")}
                                    {header("marks", "[dudoso]+[ilegible]")}
                                    <th className="text-end"><Help k="tokens">Tokens entrada / salida</Help></th>
                                    {header("cost", "Costo por corrida")}
                                    {header("seconds", "Tiempo")}
                                </tr>
                            </thead>
                            <tbody style={{ fontVariantNumeric: "tabular-nums" }}>
                                {sorted.map((e) => (
                                    <tr key={e.id}>
                                        <td className="text-secondary">#{e.number}</td>
                                        <td style={{ minWidth: 200 }}>
                                            <Link href={`/admin/laboratorio?exp=${e.id}`} className="fw-medium text-decoration-none">{e.label}</Link>
                                            <div className="text-secondary">{new Date(e.createdAt).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" })}</div>
                                            {e.notes && <div className="text-secondary text-truncate" style={{ maxWidth: 280 }} title={e.notes}>{e.notes}</div>}
                                        </td>
                                        <td className="text-secondary" style={{ minWidth: 190 }}>
                                            {e.modelLabel} · {e.promptIsDefault ? "prompt de producción" : "prompt editado"}
                                            <div>temp. {e.temperature ?? "def."}{e.highResolution ? " · res. alta" : ""}{e.minimalThinking ? " · razon. mínimo" : ""}{e.withPauta ? " · con pauta" : ""}</div>
                                        </td>
                                        <td className="text-end">{e.files.length}</td>
                                        <td className="text-end">{e.summary.okRuns}{e.summary.failed ? <span className="text-danger"> (+{e.summary.failed})</span> : ""}</td>
                                        {cell("agreement", e.summary.agreementNumbers, pct(e.summary.agreementNumbers))}
                                        {cell("unstable", e.summary.unstableTotal, e.summary.unstableTotal === null ? "—" : String(e.summary.unstableTotal))}
                                        {cell("reference", e.summary.referenceNumbers, pct(e.summary.referenceNumbers))}
                                        {cell("expected", expectedPct(e.summary), e.summary.expectedTotal ? `${e.summary.expectedFound}/${e.summary.expectedTotal}` : "—")}
                                        {cell("marks", e.summary.marksMean, num1(e.summary.marksMean))}
                                        <td className="text-end text-nowrap">{tok(e.summary.promptTokens)} / {tok(e.summary.completionTokens)}</td>
                                        {cell("cost", e.summary.costPerRun, usd(e.summary.costPerRun))}
                                        {cell("seconds", e.summary.secondsMean, e.summary.secondsMean === null ? "—" : `${e.summary.secondsMean.toFixed(0)} s`)}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            <div className="card border-0 shadow-sm">
                <div className="card-body">
                    <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap mb-2">
                        <div>
                            <h2 className="h6 fw-semibold mb-1">Por examen</h2>
                            <p className="small text-secondary mb-0">Cada fila es un examen y cada columna un experimento. Más oscuro = valor más alto dentro de la tabla. Sirve para ver qué exámenes cuestan en todos los experimentos y si un cambio mejoró a todos o solo a algunos.</p>
                        </div>
                        <div className="d-flex align-items-center gap-2">
                        <span className="small text-secondary"><Help k={matrixMetric}>¿Qué mide?</Help></span>
                        <select className="form-select form-select-sm w-auto" style={{ minWidth: 290 }} value={matrixMetric} onChange={(e) => setMatrixMetric(e.target.value as MatrixMetric)} aria-label="Métrica de la tabla por examen">
                            {MATRIX_METRICS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
                        </select>
                        </div>
                    </div>
                    <div className="table-responsive">
                        <table className="table table-sm small align-middle mb-0" style={{ fontVariantNumeric: "tabular-nums" }}>
                            <thead>
                                <tr className="text-secondary">
                                    <th>Examen</th>
                                    {shown.map((e) => <th key={e.id} className="text-center" title={`${e.label} · ${e.modelLabel}`}>#{e.number}</th>)}
                                    <th className="text-end">Promedio</th>
                                </tr>
                            </thead>
                            <tbody>
                                {matrix.rows.map(([key, name]) => {
                                    const vals = shown.map((e) => {
                                        const f = e.files.find((x) => x.key === key);
                                        return f ? matrixValue(f, matrixMetric) : null;
                                    });
                                    const avg = mean(vals);
                                    return (
                                        <tr key={key}>
                                            <td className="fw-medium text-nowrap">{name}</td>
                                            {vals.map((v, i) => (
                                                <td key={shown[i].id} className="text-center" style={{ ...cellStyle(v), borderLeft: "2px solid #ffffff" }}
                                                    title={`${name} · #${shown[i].number} ${shown[i].label}: ${v === null ? "sin dato" : metricDef.percent ? pct(v) : num1(v)}`}>
                                                    {v === null ? <span className="text-secondary">—</span> : metricDef.percent ? (Math.floor(v * 1000) / 10).toLocaleString("es-CL", { maximumFractionDigits: 1 }) : num1(v)}
                                                </td>
                                            ))}
                                            <td className="text-end fw-medium">{metricDef.percent ? pct(avg) : num1(avg)}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {metricDef.percent && <div className="form-text">Valores en %. &quot;—&quot;: el examen no estuvo en ese experimento o no tiene esa métrica.</div>}
                </div>
            </div>
        </div>
    );
}
