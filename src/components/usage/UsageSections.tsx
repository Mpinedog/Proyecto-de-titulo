import type { Prisma } from "@prisma/client";
import type { ReactNode } from "react";
import Link from "next/link";
import { CalendarClock, DollarSign, ListChecks, PieChart, Zap } from "lucide-react";
import { Card } from "@/components/common";
import { activityLabel } from "@/lib/activity";
import { sessionSignals, type SessionStep } from "@/lib/professorUsage";
import type { ProfessorUsageData } from "@/lib/professorUsageServer";
import { describeDetails } from "@/app/(panel)/admin/activityView";

// 04-dic-2026: secciones de la ficha de uso, compartidas por la ficha del ADMIN
// (/admin/profesores/[id]) y la pestaña «Uso de IA» del profesor (/uso).
// audience = "self": textos en segunda persona, nombres de agentes sin jerga y
// sin las señales internas (pauta leída dos veces, exportar sin revisar...).

export type UsageAudience = "admin" | "self";

const SESSIONS_SHOWN = 20;

const ADMIN_AGENT_LABELS: Record<string, string> = {
    Grader: "Grader",
    Pauta: "Agente de pauta",
    Ingesta: "Agente de Ingesta",
    Laboratorio: "Laboratorio de transcripción",
};
const SELF_AGENT_LABELS: Record<string, string> = {
    Grader: "Corrección de exámenes",
    Pauta: "Lectura de pautas",
    Ingesta: "Transcripción de exámenes",
    Laboratorio: "Laboratorio",
};

function agentName(role: string, audience: UsageAudience): string {
    return (audience === "self" ? SELF_AGENT_LABELS : ADMIN_AGENT_LABELS)[role] ?? role;
}

const nf = (n: number, d = 1) => n.toLocaleString("es-CL", { minimumFractionDigits: d, maximumFractionDigits: d });

/** US$ con coma decimal; montos chicos con 3 decimales (una corrección cuesta ~US$ 0,03). */
export function formatUsdShort(usd: number): string {
    if (usd === 0) return "US$ 0";
    if (usd < 0.001) return "< US$ 0,001";
    return `US$ ${nf(usd, usd >= 1 ? 2 : 3)}`;
}

function chileTime(d: Date): string {
    return new Date(d).toLocaleTimeString("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit" });
}

function chileDate(d: Date): string {
    return new Date(d).toLocaleDateString("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "2-digit", year: "2-digit" });
}

function duration(from: Date, to: Date): string {
    const min = Math.round((to.getTime() - from.getTime()) / 60_000);
    if (min < 1) return "menos de 1 min";
    if (min < 60) return `${min} min`;
    return `${Math.floor(min / 60)} h ${min % 60} min`;
}

function barClass(pct: number): string {
    if (pct >= 90) return "bg-danger";
    if (pct >= 70) return "bg-warning";
    return "bg-success";
}

function stepSummary(step: SessionStep, audience: UsageAudience): string {
    // El error técnico (con la respuesta cruda de la IA) es para el ADMIN.
    if (audience === "self" && step.action === "grading.ai_failed") {
        return step.count === 1 ? "puedes volver a corregirla desde la evaluación" : "puedes volver a corregirlas desde la evaluación";
    }
    if (step.grades.length > 1) {
        const avg = step.grades.reduce((a, b) => a + b, 0) / step.grades.length;
        return `${step.grades.length} notas, de ${nf(Math.min(...step.grades))} a ${nf(Math.max(...step.grades))} (promedio ${nf(avg)})`;
    }
    return step.count === 1 ? describeDetails(step.action, step.details as Prisma.JsonValue) : "";
}

function ProgressBar({ pct, label }: { pct: number; label: string }) {
    return (
        <div className="progress mb-2" style={{ height: 8 }} role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
            <div className={`progress-bar ${barClass(pct)}`} style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
    );
}

// ─── Cuánto queda ─────────────────────────────────────────────────────────────

export function BudgetSection({
    data,
    audience,
    costEditor,
    correctionEditor,
}: {
    data: ProfessorUsageData;
    audience: UsageAudience;
    /** Solo en la ficha del ADMIN: editores del tope y del límite. */
    costEditor?: ReactNode;
    correctionEditor?: ReactNode;
}) {
    const b = data.budget;
    const self = audience === "self";
    const correctionPct = b.correctionLimit ? (b.correctionsUsed / b.correctionLimit) * 100 : null;
    return (
        <>
            <h2 className="h5 fw-semibold mb-3 d-flex align-items-center gap-2">
                <DollarSign size={18} /> {self ? "Tu saldo" : "Cuánto le queda"}
            </h2>
            <div className="row g-3 mb-4">
                <div className="col-12 col-lg-4">
                    <Card hover={false} className="border-0">
                        <div className="text-secondary small mb-1">{self ? "Has gastado en IA" : "Gasto en IA"}</div>
                        <div className="h4 fw-bold mb-1">
                            {formatUsdShort(b.costUsedUsd)}
                            {b.costLimitUsd !== null && <span className="text-secondary fs-6 fw-normal"> de {formatUsdShort(b.costLimitUsd)}</span>}
                        </div>
                        {b.costUsedPct !== null && <ProgressBar pct={b.costUsedPct} label="Gasto sobre el tope" />}
                        <div className="small">
                            {b.costRemainingUsd === null
                                ? self ? "No tienes tope de gasto." : "Sin tope de gasto"
                                : <>{self ? "Te quedan" : "Quedan"} <strong>{formatUsdShort(b.costRemainingUsd)}</strong> ({nf(Math.max(0, 100 - (b.costUsedPct ?? 0)), 0)} %)</>}
                        </div>
                        {costEditor && <div className="small text-secondary d-flex align-items-center gap-2 mt-2">Tope: {costEditor}</div>}
                    </Card>
                </div>
                <div className="col-12 col-lg-4">
                    <Card hover={false} className="border-0">
                        <div className="text-secondary small mb-1">Correcciones con IA</div>
                        <div className="h4 fw-bold mb-1">
                            {b.correctionsUsed}
                            {b.correctionLimit !== null && <span className="text-secondary fs-6 fw-normal"> de {b.correctionLimit}</span>}
                        </div>
                        {correctionPct !== null && <ProgressBar pct={correctionPct} label="Correcciones sobre el límite" />}
                        <div className="small">
                            {b.correctionsRemaining === null
                                ? self ? "No tienes límite de correcciones." : "Sin límite de correcciones"
                                : <>{self ? "Te quedan" : "Quedan"} <strong>{b.correctionsRemaining}</strong></>}
                        </div>
                        {correctionEditor && <div className="small text-secondary d-flex align-items-center gap-2 mt-2">Límite: {correctionEditor}</div>}
                    </Card>
                </div>
                <div className="col-12 col-lg-4">
                    <Card hover={false} className="border-0">
                        <div className="text-secondary small mb-1">{self ? "Te alcanza para" : "Le alcanza para"}</div>
                        {b.blockedBy ? (
                            <>
                                <div className="h4 fw-bold mb-1 text-danger">0 exámenes</div>
                                <span className="badge text-bg-danger">
                                    {b.blockedBy === "cost" ? "Se alcanzó el tope de gasto" : "Se alcanzó el límite de correcciones"}
                                </span>
                                {self && <div className="small text-secondary mt-2">Para seguir corrigiendo con IA, pide al administrador que lo amplíe.</div>}
                            </>
                        ) : (
                            <div className="h4 fw-bold mb-1">
                                {b.examsLeft === null ? "Sin tope" : `≈ ${b.examsLeft} ${b.examsLeft === 1 ? "examen" : "exámenes"} más`}
                            </div>
                        )}
                        <div className="small text-secondary mt-2">
                            {b.avgCostPerCorrectionUsd === null
                                ? self ? "Cuando corrijas con IA, aquí verás cuánto te cuesta cada examen." : "Todavía no corrige con IA: no hay un costo promedio."
                                : <>Cada examen {self ? "te" : "le"} ha costado en promedio <strong>{formatUsdShort(b.avgCostPerCorrectionUsd)}</strong>, todo incluido (lectura de la pauta, transcripción y correcciones que fallaron).</>}
                        </div>
                    </Card>
                </div>
            </div>
        </>
    );
}

// ─── En qué se gastó ──────────────────────────────────────────────────────────

export function SpendSection({ data, audience }: { data: ProfessorUsageData; audience: UsageAudience }) {
    const self = audience === "self";
    const name = (aid: string | null) => (aid === null ? "Sin evaluación" : data.titleOf[aid] ?? "Evaluación eliminada");
    return (
        <>
            <h2 className="h5 fw-semibold mb-3 d-flex align-items-center gap-2">
                <PieChart size={18} /> {self ? "En qué lo has gastado" : "En qué lo gastó"}
            </h2>
            <div className="row g-3 mb-4">
                <div className="col-12 col-xl-5">
                    <Card hover={false} className="border-0">
                        <div className="fw-medium mb-2">Por tarea</div>
                        <div className="table-responsive">
                            <table className="table table-sm align-middle mb-0" style={{ fontSize: "0.85rem" }}>
                                <thead>
                                    <tr>
                                        <th>{self ? "Tarea" : "Agente"}</th>
                                        <th className="text-end">Veces</th>
                                        <th className="text-end" title="Llamadas a la IA que fallaron o se repitieron: también se cobran">Fallidas</th>
                                        <th className="text-end">Costo</th>
                                        <th className="text-end">% del gasto</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.byAgent.length === 0 && <tr><td colSpan={5} className="text-center text-secondary py-3">{self ? "Todavía no has usado la IA." : "Sin llamadas a la IA."}</td></tr>}
                                    {data.byAgent.map((a) => (
                                        <tr key={a.agentRole}>
                                            <td>{agentName(a.agentRole, audience)}</td>
                                            <td className="text-end">{a.calls}</td>
                                            <td className="text-end" title={a.failedCalls > 0 ? `${formatUsdShort(a.failedCostUsd)} en llamadas que no sirvieron${a.retriedCalls > 0 ? ` (${a.retriedCalls} se repitieron solas)` : ""}` : undefined}>
                                                {a.failedCalls > 0 ? <span className="text-danger">{a.failedCalls}</span> : "—"}
                                            </td>
                                            <td className="text-end fw-medium">{formatUsdShort(a.costUsd)}</td>
                                            <td className="text-end text-secondary">{nf(a.share * 100, 0)} %</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </Card>
                </div>
                <div className="col-12 col-xl-7">
                    <Card hover={false} className="border-0">
                        <div className="fw-medium mb-2">Por evaluación</div>
                        <div className="table-responsive">
                            <table className="table table-sm align-middle mb-0" style={{ fontSize: "0.85rem" }}>
                                <thead>
                                    <tr>
                                        <th>Curso · evaluación</th>
                                        <th>Último uso</th>
                                        <th className="text-end">Correcciones</th>
                                        <th className="text-end">Fallidas</th>
                                        <th className="text-end" title="Notas revisadas o publicadas por un profesor, de las que hay hoy">Revisadas</th>
                                        <th className="text-end">Costo</th>
                                        <th className="text-end">Por examen</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.byAssessment.length === 0 && <tr><td colSpan={7} className="text-center text-secondary py-3">{self ? "Todavía no has usado la IA." : "Sin llamadas a la IA."}</td></tr>}
                                    {data.byAssessment.map((a) => {
                                        const review = a.assessmentId ? data.reviewOf[a.assessmentId] : undefined;
                                        return (
                                            <tr key={a.assessmentId ?? "ninguna"}>
                                                <td>
                                                    {a.assessmentId && data.titleOf[a.assessmentId]
                                                        ? <Link href={`/evaluaciones/${a.assessmentId}`}>{name(a.assessmentId)}</Link>
                                                        : <span className="text-secondary fst-italic">{name(a.assessmentId)}</span>}
                                                </td>
                                                <td className="text-secondary text-nowrap">{chileDate(a.lastAt)}</td>
                                                <td className="text-end">{a.corrections}</td>
                                                <td className="text-end">{a.failedCalls > 0 ? <span className="text-danger">{a.failedCalls}</span> : "—"}</td>
                                                <td className="text-end">
                                                    {review ? <span className={review.reviewed === 0 ? "text-warning-emphasis fw-medium" : ""}>{review.reviewed} de {review.total}</span> : "—"}
                                                </td>
                                                <td className="text-end fw-medium">{formatUsdShort(a.costUsd)}</td>
                                                <td className="text-end text-secondary">{a.corrections > 0 ? formatUsdShort(a.costUsd / a.corrections) : "—"}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </Card>
                </div>
            </div>
        </>
    );
}

// ─── Qué hizo y cuándo ────────────────────────────────────────────────────────

export function SessionsSection({ data, audience }: { data: ProfessorUsageData; audience: UsageAudience }) {
    const self = audience === "self";
    const name = (aid: string) => data.titleOf[aid] ?? "Evaluación eliminada";
    // El profesor ve en qué usó su saldo: las sesiones sin IA quedan fuera.
    const sessions = self ? data.sessions.filter((s) => s.llmCalls > 0) : data.sessions;
    return (
        <>
            <h2 className="h5 fw-semibold mb-1 d-flex align-items-center gap-2">
                <CalendarClock size={18} /> {self ? "Qué has hecho con tu saldo" : "Sesiones de trabajo"}
            </h2>
            <p className="text-secondary small mb-3">
                {self
                    ? "Cada bloque es una sesión de trabajo en que usaste la IA, con lo que hiciste y lo que costó."
                    : "Lo que hizo, agrupado en sesiones (una sesión termina tras 30 min sin actividad), con el costo de la IA de cada una."}
                {sessions.length > SESSIONS_SHOWN && ` Se muestran las ${SESSIONS_SHOWN} más recientes de ${sessions.length}.`}
            </p>
            {sessions.length === 0 && (
                <Card hover={false} className="border-0">
                    <div className="text-secondary text-center py-3">{self ? "Todavía no has usado la IA." : "Sin actividad registrada."}</div>
                </Card>
            )}
            <div className="d-flex flex-column gap-3">
                {sessions.slice(0, SESSIONS_SHOWN).map((s) => {
                    const signals = self ? [] : sessionSignals(s);
                    return (
                        <Card key={s.start.toISOString()} hover={false} className="border-0">
                            <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
                                <div>
                                    <div className="fw-semibold">
                                        {s.start.toLocaleDateString("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long" })},{" "}
                                        {chileTime(s.start)}–{chileTime(s.end)}
                                        <span className="text-secondary fw-normal"> · {duration(s.start, s.end)}</span>
                                    </div>
                                    {s.assessmentIds.length > 0 && <div className="text-secondary small">{s.assessmentIds.map(name).join(" · ")}</div>}
                                </div>
                                <div className="text-end small">
                                    {s.llmCalls > 0 ? (
                                        <>
                                            <div className="d-flex align-items-center gap-1 justify-content-end"><Zap size={14} /> <strong>{formatUsdShort(s.costUsd)}</strong></div>
                                            <div className="text-secondary">
                                                {s.corrections} {s.corrections === 1 ? "corrección" : "correcciones"}
                                                {s.failedCalls > 0 && <span className="text-danger"> · {s.failedCalls} {s.failedCalls === 1 ? "fallida" : "fallidas"}</span>}
                                            </div>
                                        </>
                                    ) : <span className="text-secondary">Sin uso de IA</span>}
                                </div>
                            </div>
                            {signals.length > 0 && (
                                <div className="d-flex flex-wrap gap-2 mb-2">
                                    {signals.map((sig) => (
                                        <span key={sig.text} className={`app-soft-badge ${sig.kind === "warning" ? "bg-warning-subtle text-warning-emphasis" : "bg-info-subtle text-info-emphasis"}`} style={{ fontSize: "0.75rem" }}>
                                            {sig.text}
                                        </span>
                                    ))}
                                </div>
                            )}
                            {s.steps.length > 0 ? (
                                <ul className="list-unstyled mb-0 small">
                                    {s.steps.map((step, i) => {
                                        const extra = stepSummary(step, audience);
                                        return (
                                            <li key={i} className="d-flex gap-2 py-1 border-top">
                                                <span className="text-secondary text-nowrap" style={{ minWidth: 92 }}>
                                                    {chileTime(step.first)}{chileTime(step.last) !== chileTime(step.first) ? `–${chileTime(step.last)}` : ""}
                                                </span>
                                                <span className="d-flex align-items-start gap-1">
                                                    <ListChecks size={14} className="text-secondary mt-1 flex-shrink-0" />
                                                    <span>
                                                        {activityLabel(step.action)}
                                                        {step.count > 1 && <span className="badge text-bg-light border ms-1">×{step.count}</span>}
                                                        {extra && <span className="text-secondary"> — {extra}</span>}
                                                    </span>
                                                </span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            ) : (
                                <div className="small text-secondary">
                                    {self
                                        ? "Uso de IA en tus cursos sin acciones tuyas (por ejemplo, un lote que siguió corriendo o un profesor con acceso a tu curso)."
                                        : "Solo llamadas a la IA (por ejemplo, un lote que siguió corriendo)."}
                                </div>
                            )}
                        </Card>
                    );
                })}
            </div>
        </>
    );
}
