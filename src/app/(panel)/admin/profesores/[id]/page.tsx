import type { Prisma } from "@prisma/client";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CalendarClock, DollarSign, ListChecks, PieChart, Zap } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { ensureModelCatalog } from "@/lib/bedrockCatalog";
import { Card } from "@/components/common";
import { activityLabel } from "@/lib/activity";
import { formatUsd } from "@/lib/costLimit";
import {
    buildSessions,
    sessionSignals,
    summarizeBudget,
    traceCostUsd,
    usageByAgent,
    usageByAssessment,
    type SessionStep,
} from "@/lib/professorUsage";
import { AdminTabs } from "../../AdminTabs";
import { ProfessorLimitEditor } from "../../ProfessorLimitEditor";
import { agentLabel, formatCost } from "../../executions";
import { describeDetails, formatChile, timeAgo } from "../../activityView";

// 04-dic-2026: ficha de un profesor — cuánto le queda, en qué gastó y qué hizo
// (src/lib/professorUsage.ts). El gasto es el de los cursos a su cargo (el que
// cuenta para su tope); la actividad, la de su cuenta. El registro de actividad
// existe desde el 27-nov-2026.

const SESSIONS_SHOWN = 20;
const REVIEWED = new Set(["HUMAN_AUDITED", "PUBLISHED"]);

const nf = (n: number, d = 1) => n.toLocaleString("es-CL", { minimumFractionDigits: d, maximumFractionDigits: d });

function chileTime(d: Date): string {
    return new Date(d).toLocaleTimeString("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit" });
}

function duration(from: Date, to: Date): string {
    const min = Math.round((to.getTime() - from.getTime()) / 60_000);
    if (min < 1) return "menos de 1 min";
    if (min < 60) return `${min} min`;
    return `${Math.floor(min / 60)} h ${min % 60} min`;
}

function stepSummary(step: SessionStep): string {
    if (step.grades.length > 1) {
        const avg = step.grades.reduce((a, b) => a + b, 0) / step.grades.length;
        return `${step.grades.length} notas, de ${nf(Math.min(...step.grades))} a ${nf(Math.max(...step.grades))} (promedio ${nf(avg)})`;
    }
    return step.count === 1 ? describeDetails(step.action, step.details as Prisma.JsonValue) : "";
}

function barClass(pct: number): string {
    if (pct >= 90) return "bg-danger";
    if (pct >= 70) return "bg-warning";
    return "bg-success";
}

export default async function ProfessorUsagePage({ params }: { params: Promise<{ id: string }> }) {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") redirect("/inicio");
    await ensureModelCatalog();
    const { id } = await params;

    const user = await prisma.user.findUnique({
        where: { id },
        select: {
            id: true, name: true, email: true, role: true, createdAt: true, lastSeenAt: true,
            correctionLimit: true, costLimitUsd: true,
        },
    });
    if (!user || user.role === "STUDENT") notFound();

    const [traces, events] = await Promise.all([
        prisma.evaluationTrace.findMany({
            where: { professorId: id, agentRole: { not: "Router" } },
            orderBy: { createdAt: "asc" },
            select: {
                createdAt: true, agentRole: true, status: true, errorMessage: true, modelUsed: true,
                promptTokens: true, completionTokens: true, cacheCreationTokens: true, cacheReadTokens: true,
                assessmentId: true,
            },
        }),
        prisma.activityEvent.findMany({
            where: { userId: id },
            orderBy: { createdAt: "asc" },
            select: { createdAt: true, action: true, assessmentId: true, details: true },
        }),
    ]);

    const costUsedUsd = traces.reduce((s, t) => s + traceCostUsd(t), 0);
    const correctionsUsed = traces.filter((t) => t.agentRole === "Grader" && t.status === "ok").length;
    const budget = summarizeBudget({ costUsedUsd, costLimitUsd: user.costLimitUsd, correctionsUsed, correctionLimit: user.correctionLimit });
    const byAgent = usageByAgent(traces);
    const byAssessment = usageByAssessment(traces);
    const sessions = buildSessions(events, traces);

    // Títulos y notas revisadas de las evaluaciones que aparecen (las borradas no vuelven).
    const assessmentIds = [...new Set([
        ...byAssessment.map((a) => a.assessmentId),
        ...sessions.flatMap((s) => s.assessmentIds),
    ].filter((x): x is string => !!x))];
    const [assessments, gradings] = await Promise.all([
        prisma.assessment.findMany({
            where: { id: { in: assessmentIds } },
            select: { id: true, title: true, course: { select: { name: true } } },
        }),
        prisma.grading.findMany({
            where: { submission: { assessmentId: { in: assessmentIds } } },
            select: { status: true, submission: { select: { assessmentId: true } } },
        }),
    ]);
    const titleOf = new Map(assessments.map((a) => [a.id, `${a.course.name} · ${a.title}`]));
    const reviewOf = new Map<string, { total: number; reviewed: number }>();
    for (const g of gradings) {
        const r = reviewOf.get(g.submission.assessmentId) ?? { total: 0, reviewed: 0 };
        r.total += 1;
        if (REVIEWED.has(g.status)) r.reviewed += 1;
        reviewOf.set(g.submission.assessmentId, r);
    }
    const assessmentName = (aid: string | null) =>
        aid === null ? "Sin evaluación" : titleOf.get(aid) ?? "Evaluación eliminada";
    const visits = events.filter((e) => e.action === "session.visit" || e.action === "auth.login").length;

    return (
        <div className="container-fluid px-0">
            <div className="mb-3">
                <Link href="/admin" className="small text-decoration-none d-inline-flex align-items-center gap-1 mb-2">
                    <ArrowLeft size={14} /> Volver al resumen
                </Link>
                <h1 className="h2 fw-bold mb-1">{user.name}</h1>
                <p className="text-secondary mb-0">
                    {user.email} · {user.role === "ADMIN" ? "Administrador" : "Profesor"} · cuenta creada el {formatChile(user.createdAt)} ·
                    último acceso: {timeAgo(user.lastSeenAt)} · {visits} {visits === 1 ? "entrada" : "entradas"}
                </p>
                <div className="d-flex gap-2 mt-2">
                    <Link href={`/admin/actividad?usuario=${user.id}`} className="btn btn-outline-secondary btn-sm">Ver toda su actividad</Link>
                    <Link href={`/admin/ejecuciones?profesor=${user.id}`} className="btn btn-outline-secondary btn-sm">Ver sus ejecuciones IA</Link>
                </div>
            </div>

            <AdminTabs active="resumen" />

            {/* ── Cuánto le queda ─────────────────────────────────────────────── */}
            <h2 className="h5 fw-semibold mb-3 d-flex align-items-center gap-2"><DollarSign size={18} /> Cuánto le queda</h2>
            <div className="row g-3 mb-4">
                <div className="col-12 col-lg-4">
                    <Card hover={false} className="border-0">
                        <div className="text-secondary small mb-1">Gasto en IA</div>
                        <div className="h4 fw-bold mb-1">
                            {formatUsd(budget.costUsedUsd)}
                            {budget.costLimitUsd !== null && <span className="text-secondary fs-6 fw-normal"> de {formatUsd(budget.costLimitUsd)}</span>}
                        </div>
                        {budget.costUsedPct !== null && (
                            <div className="progress mb-2" style={{ height: 8 }} role="progressbar" aria-label="Gasto sobre el tope" aria-valuenow={Math.round(budget.costUsedPct)} aria-valuemin={0} aria-valuemax={100}>
                                <div className={`progress-bar ${barClass(budget.costUsedPct)}`} style={{ width: `${Math.min(100, budget.costUsedPct)}%` }} />
                            </div>
                        )}
                        <div className="small mb-2">
                            {budget.costRemainingUsd === null ? "Sin tope de gasto" : <>Quedan <strong>{formatUsd(budget.costRemainingUsd)}</strong> ({nf(Math.max(0, 100 - (budget.costUsedPct ?? 0)), 0)} %)</>}
                        </div>
                        <div className="small text-secondary d-flex align-items-center gap-2">
                            Tope: <ProfessorLimitEditor professorId={user.id} field="costLimitUsd" initialValue={user.costLimitUsd} nullLabel="Sin tope" />
                        </div>
                    </Card>
                </div>
                <div className="col-12 col-lg-4">
                    <Card hover={false} className="border-0">
                        <div className="text-secondary small mb-1">Correcciones con IA</div>
                        <div className="h4 fw-bold mb-1">
                            {budget.correctionsUsed}
                            {budget.correctionLimit !== null && <span className="text-secondary fs-6 fw-normal"> de {budget.correctionLimit}</span>}
                        </div>
                        {budget.correctionLimit !== null && budget.correctionLimit > 0 && (
                            <div className="progress mb-2" style={{ height: 8 }} role="progressbar" aria-label="Correcciones sobre el límite" aria-valuenow={budget.correctionsUsed} aria-valuemin={0} aria-valuemax={budget.correctionLimit}>
                                <div className={`progress-bar ${barClass((budget.correctionsUsed / budget.correctionLimit) * 100)}`} style={{ width: `${Math.min(100, (budget.correctionsUsed / budget.correctionLimit) * 100)}%` }} />
                            </div>
                        )}
                        <div className="small mb-2">
                            {budget.correctionsRemaining === null ? "Sin límite de correcciones" : <>Quedan <strong>{budget.correctionsRemaining}</strong></>}
                        </div>
                        <div className="small text-secondary d-flex align-items-center gap-2">
                            Límite: <ProfessorLimitEditor professorId={user.id} field="correctionLimit" initialValue={user.correctionLimit} />
                        </div>
                    </Card>
                </div>
                <div className="col-12 col-lg-4">
                    <Card hover={false} className="border-0">
                        <div className="text-secondary small mb-1">Le alcanza para</div>
                        {budget.blockedBy ? (
                            <>
                                <div className="h4 fw-bold mb-1 text-danger">0 exámenes</div>
                                <span className="badge text-bg-danger">
                                    Bloqueado por {budget.blockedBy === "cost" ? "el tope de gasto" : "el límite de correcciones"}
                                </span>
                            </>
                        ) : (
                            <div className="h4 fw-bold mb-1">
                                {budget.examsLeft === null ? "Sin tope" : `≈ ${budget.examsLeft} ${budget.examsLeft === 1 ? "examen" : "exámenes"} más`}
                            </div>
                        )}
                        <div className="small text-secondary mt-2">
                            {budget.avgCostPerCorrectionUsd === null
                                ? "Todavía no corrige con IA: no hay un costo promedio."
                                : <>Costo promedio por examen: <strong>{formatCost(budget.avgCostPerCorrectionUsd)}</strong>, todo incluido (pauta, transcripción, fallas y reintentos).</>}
                        </div>
                    </Card>
                </div>
            </div>

            {/* ── En qué lo gastó ─────────────────────────────────────────────── */}
            <h2 className="h5 fw-semibold mb-3 d-flex align-items-center gap-2"><PieChart size={18} /> En qué lo gastó</h2>
            <div className="row g-3 mb-4">
                <div className="col-12 col-xl-5">
                    <Card hover={false} className="border-0">
                        <div className="fw-medium mb-2">Por agente</div>
                        <div className="table-responsive">
                            <table className="table table-sm align-middle mb-0" style={{ fontSize: "0.85rem" }}>
                                <thead>
                                    <tr><th>Agente</th><th className="text-end">Llamadas</th><th className="text-end">Sin servir</th><th className="text-end">Costo</th><th className="text-end">% del gasto</th></tr>
                                </thead>
                                <tbody>
                                    {byAgent.length === 0 && <tr><td colSpan={5} className="text-center text-secondary py-3">Sin llamadas a la IA.</td></tr>}
                                    {byAgent.map((a) => (
                                        <tr key={a.agentRole}>
                                            <td>{agentLabel(a.agentRole)}</td>
                                            <td className="text-end">{a.calls}</td>
                                            <td className="text-end" title={a.failedCalls > 0 ? `Se pagaron ${formatCost(a.failedCostUsd)} en llamadas que no sirvieron${a.retriedCalls > 0 ? ` (${a.retriedCalls} se reintentaron)` : ""}` : undefined}>
                                                {a.failedCalls > 0 ? <span className="text-danger">{a.failedCalls}{a.retriedCalls > 0 ? ` (${a.retriedCalls} reintent.)` : ""}</span> : "—"}
                                            </td>
                                            <td className="text-end fw-medium">{formatCost(a.costUsd)}</td>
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
                                    <tr><th>Curso · evaluación</th><th>Cuándo</th><th className="text-end">Correcciones</th><th className="text-end">Fallidas</th><th className="text-end" title="Notas que el profesor revisó o publicó, de las que hay hoy">Revisadas</th><th className="text-end">Costo</th><th className="text-end">Por examen</th></tr>
                                </thead>
                                <tbody>
                                    {byAssessment.length === 0 && <tr><td colSpan={7} className="text-center text-secondary py-3">Sin llamadas a la IA.</td></tr>}
                                    {byAssessment.map((a) => {
                                        const review = a.assessmentId ? reviewOf.get(a.assessmentId) : undefined;
                                        return (
                                            <tr key={a.assessmentId ?? "ninguna"}>
                                                <td>
                                                    {a.assessmentId && titleOf.has(a.assessmentId)
                                                        ? <Link href={`/evaluaciones/${a.assessmentId}`}>{assessmentName(a.assessmentId)}</Link>
                                                        : <span className="text-secondary fst-italic">{assessmentName(a.assessmentId)}</span>}
                                                </td>
                                                <td className="text-secondary text-nowrap">{formatChile(a.lastAt)}</td>
                                                <td className="text-end">{a.corrections}</td>
                                                <td className="text-end">{a.failedCalls > 0 ? <span className="text-danger">{a.failedCalls}</span> : "—"}</td>
                                                <td className="text-end">
                                                    {review ? <span className={review.reviewed === 0 ? "text-warning-emphasis fw-medium" : ""}>{review.reviewed} de {review.total}</span> : "—"}
                                                </td>
                                                <td className="text-end fw-medium">{formatCost(a.costUsd)}</td>
                                                <td className="text-end text-secondary">{a.corrections > 0 ? formatCost(a.costUsd / a.corrections) : "—"}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </Card>
                </div>
            </div>

            {/* ── Qué hizo y cuándo ───────────────────────────────────────────── */}
            <h2 className="h5 fw-semibold mb-1 d-flex align-items-center gap-2"><CalendarClock size={18} /> Sesiones de trabajo</h2>
            <p className="text-secondary small mb-3">
                Lo que hizo, agrupado en sesiones (una sesión termina tras 30 min sin actividad), con el costo de la IA de cada una.
                {sessions.length > SESSIONS_SHOWN && ` Se muestran las ${SESSIONS_SHOWN} más recientes de ${sessions.length}.`}
            </p>
            {sessions.length === 0 && <Card hover={false} className="border-0"><div className="text-secondary text-center py-3">Sin actividad registrada.</div></Card>}
            <div className="d-flex flex-column gap-3">
                {sessions.slice(0, SESSIONS_SHOWN).map((s) => {
                    const signals = sessionSignals(s);
                    return (
                        <Card key={s.start.toISOString()} hover={false} className="border-0">
                            <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
                                <div>
                                    <div className="fw-semibold">
                                        {s.start.toLocaleDateString("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long" })},{" "}
                                        {chileTime(s.start)}–{chileTime(s.end)}
                                        <span className="text-secondary fw-normal"> · {duration(s.start, s.end)}</span>
                                    </div>
                                    {s.assessmentIds.length > 0 && (
                                        <div className="text-secondary small">{s.assessmentIds.map(assessmentName).join(" · ")}</div>
                                    )}
                                </div>
                                <div className="text-end small">
                                    {s.llmCalls > 0 ? (
                                        <>
                                            <div className="d-flex align-items-center gap-1 justify-content-end"><Zap size={14} /> <strong>{formatCost(s.costUsd)}</strong></div>
                                            <div className="text-secondary">
                                                {s.llmCalls} {s.llmCalls === 1 ? "llamada" : "llamadas"} · {s.corrections} {s.corrections === 1 ? "corrección" : "correcciones"}
                                                {s.failedCalls > 0 && <span className="text-danger"> · {s.failedCalls} sin servir</span>}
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
                                        const extra = stepSummary(step);
                                        return (
                                            <li key={i} className="d-flex gap-2 py-1 border-top">
                                                <span className="text-secondary text-nowrap" style={{ minWidth: 92 }}>
                                                    {chileTime(step.first)}{step.count > 1 && step.last.getTime() !== step.first.getTime() ? `–${chileTime(step.last)}` : ""}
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
                                <div className="small text-secondary">Solo llamadas a la IA (por ejemplo, un lote que siguió corriendo).</div>
                            )}
                        </Card>
                    );
                })}
            </div>
        </div>
    );
}
