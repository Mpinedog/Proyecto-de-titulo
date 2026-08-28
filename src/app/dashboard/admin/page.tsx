import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { Card } from "@/components/common";
import { ProfessorLimitEditor } from "./ProfessorLimitEditor";
import { ConsumptionCharts, type ChartDataPoint } from "./ConsumptionCharts";
import { Users, Zap, DollarSign, BarChart2, Clock, TrendingUp, UserCog } from "lucide-react";
import Link from "next/link";

const MODEL_PRICING: Record<string, { input: number; output: number }> = {
    "claude-haiku-4-5-20251001": { input: 0.25, output: 1.25 },
    "claude-sonnet-4-6": { input: 3.0, output: 15.0 },
    "claude-opus-4-8": { input: 15.0, output: 75.0 },
};

function estimateCost(modelUsed: string, promptTokens: number, completionTokens: number): number {
    const key = Object.keys(MODEL_PRICING).find((k) => modelUsed.includes(k)) ?? "claude-sonnet-4-6";
    const p = MODEL_PRICING[key];
    return (promptTokens * p.input + completionTokens * p.output) / 1_000_000;
}

function formatCost(usd: number): string {
    if (usd < 0.001) return "< $0.001";
    return `$${usd.toFixed(4)}`;
}

function formatTokens(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
}

function modelLabel(model: string): string {
    if (model.includes("haiku")) return "Haiku";
    if (model.includes("opus")) return "Opus";
    if (model.includes("sonnet")) return "Sonnet";
    return model;
}

function modelBadgeClass(model: string): string {
    if (model.includes("haiku")) return "bg-success-subtle text-success";
    if (model.includes("opus")) return "bg-danger-subtle text-danger";
    return "bg-primary-subtle text-primary";
}

function statusLabel(status: string): string {
    const m: Record<string, string> = {
        PENDING: "Pendiente",
        AI_GRADED: "Calificado IA",
        HUMAN_AUDITED: "Auditado",
        PUBLISHED: "Publicado",
    };
    return m[status] ?? status;
}

export default async function AdminPage() {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") redirect("/dashboard");

    // ── Professors with full stats ────────────────────────────────────────────
    const professors = await prisma.user.findMany({
        where: { role: "PROFESSOR" },
        orderBy: { name: "asc" },
        select: {
            id: true,
            name: true,
            email: true,
            correctionLimit: true,
            maxTokensPerCorrection: true,
            courses: {
                select: {
                    assessments: {
                        select: {
                            submissions: {
                                select: {
                                    grading: {
                                        select: {
                                            id: true,
                                            status: true,
                                            gradingDetails: {
                                                select: {
                                                    traces: {
                                                        select: {
                                                            promptTokens: true,
                                                            completionTokens: true,
                                                            modelUsed: true,
                                                        },
                                                    },
                                                },
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        },
    });

    const professorStats = professors.map((prof) => {
        const allGradings = prof.courses.flatMap((c) =>
            c.assessments.flatMap((a) => a.submissions.flatMap((s) => (s.grading ? [s.grading] : []))),
        );
        const allTraces = allGradings.flatMap((g) => g.gradingDetails.flatMap((d) => d.traces));

        const totalCorrections = allGradings.length;
        const totalPromptTokens = allTraces.reduce((sum, t) => sum + t.promptTokens, 0);
        const totalCompletionTokens = allTraces.reduce((sum, t) => sum + t.completionTokens, 0);
        const estimatedCost = allTraces.reduce(
            (sum, t) => sum + estimateCost(t.modelUsed, t.promptTokens, t.completionTokens),
            0,
        );

        return {
            id: prof.id,
            name: prof.name,
            email: prof.email,
            correctionLimit: prof.correctionLimit,
            maxTokensPerCorrection: prof.maxTokensPerCorrection,
            totalCorrections,
            totalPromptTokens,
            totalCompletionTokens,
            estimatedCost,
        };
    });

    // ── Global totals ──────────────────────────────────────────────────────────
    const globalCorrections = professorStats.reduce((s, p) => s + p.totalCorrections, 0);
    const globalPromptTokens = professorStats.reduce((s, p) => s + p.totalPromptTokens, 0);
    const globalCompletionTokens = professorStats.reduce((s, p) => s + p.totalCompletionTokens, 0);
    const globalCost = professorStats.reduce((s, p) => s + p.estimatedCost, 0);
    const avgCost = globalCorrections > 0 ? globalCost / globalCorrections : 0;

    // ── Time-series chart data ─────────────────────────────────────────────────
    type RawPoint = {
        period: Date;
        corrections: bigint;
        prompt_tokens: bigint;
        completion_tokens: bigint;
        cost_usd: string | null;
    };

    const COST_CASE = `
      CASE
        WHEN et.model_used LIKE '%haiku%' THEN et.prompt_tokens * 0.25 + et.completion_tokens * 1.25
        WHEN et.model_used LIKE '%opus%'  THEN et.prompt_tokens * 15.0 + et.completion_tokens * 75.0
        ELSE                                   et.prompt_tokens * 3.0  + et.completion_tokens * 15.0
      END
    `;

    const [weeklyRaw, monthlyRaw, annualRaw] = await Promise.all([
        prisma.$queryRawUnsafe<RawPoint[]>(`
            SELECT date_trunc('day', et.created_at) AS period,
                   COUNT(DISTINCT gd.grading_id)::bigint AS corrections,
                   COALESCE(SUM(et.prompt_tokens), 0)::bigint AS prompt_tokens,
                   COALESCE(SUM(et.completion_tokens), 0)::bigint AS completion_tokens,
                   (COALESCE(SUM(${COST_CASE}), 0) / 1000000.0)::text AS cost_usd
            FROM evaluation_traces et
            JOIN grading_details gd ON et.grading_detail_id = gd.id
            WHERE et.created_at >= NOW() - INTERVAL '7 days'
            GROUP BY period ORDER BY period ASC
        `),
        prisma.$queryRawUnsafe<RawPoint[]>(`
            SELECT date_trunc('day', et.created_at) AS period,
                   COUNT(DISTINCT gd.grading_id)::bigint AS corrections,
                   COALESCE(SUM(et.prompt_tokens), 0)::bigint AS prompt_tokens,
                   COALESCE(SUM(et.completion_tokens), 0)::bigint AS completion_tokens,
                   (COALESCE(SUM(${COST_CASE}), 0) / 1000000.0)::text AS cost_usd
            FROM evaluation_traces et
            JOIN grading_details gd ON et.grading_detail_id = gd.id
            WHERE et.created_at >= NOW() - INTERVAL '30 days'
            GROUP BY period ORDER BY period ASC
        `),
        prisma.$queryRawUnsafe<RawPoint[]>(`
            SELECT date_trunc('month', et.created_at) AS period,
                   COUNT(DISTINCT gd.grading_id)::bigint AS corrections,
                   COALESCE(SUM(et.prompt_tokens), 0)::bigint AS prompt_tokens,
                   COALESCE(SUM(et.completion_tokens), 0)::bigint AS completion_tokens,
                   (COALESCE(SUM(${COST_CASE}), 0) / 1000000.0)::text AS cost_usd
            FROM evaluation_traces et
            JOIN grading_details gd ON et.grading_detail_id = gd.id
            WHERE et.created_at >= NOW() - INTERVAL '12 months'
            GROUP BY period ORDER BY period ASC
        `),
    ]);

    function toChartPoints(rows: RawPoint[], mode: "day" | "month"): ChartDataPoint[] {
        return rows.map((r) => {
            const d = new Date(r.period);
            let label: string;
            if (mode === "month") {
                label = d.toLocaleDateString("es-CL", { month: "short", year: "2-digit" });
            } else {
                label = d.toLocaleDateString("es-CL", { day: "2-digit", month: "short" });
            }
            return {
                label,
                corrections: Number(r.corrections),
                promptTokens: Number(r.prompt_tokens),
                completionTokens: Number(r.completion_tokens),
                costUsd: parseFloat(r.cost_usd ?? "0"),
            };
        });
    }

    const chartWeekly = toChartPoints(weeklyRaw, "day");
    const chartMonthly = toChartPoints(monthlyRaw, "day");
    const chartAnnual = toChartPoints(annualRaw, "month");

    // ── Recent trace log ───────────────────────────────────────────────────────
    // Solo traces del Grader: los del Router (agentRole "Router") no cuelgan de
    // un GradingDetail —no hay costo/tokens por criterio que mostrar acá— y ya
    // se resumen en el gráfico de arriba vía el join a grading_details.
    const recentTraces = await prisma.evaluationTrace.findMany({
        where: { agentRole: "Grader" },
        orderBy: { createdAt: "desc" },
        take: 150,
        select: {
            id: true,
            modelUsed: true,
            promptTokens: true,
            completionTokens: true,
            executionTimeMs: true,
            createdAt: true,
            gradingDetail: {
                select: {
                    grading: {
                        select: {
                            status: true,
                            submission: {
                                select: {
                                    submittedAt: true,
                                    student: { select: { name: true } },
                                    assessment: {
                                        select: {
                                            title: true,
                                            course: {
                                                select: {
                                                    name: true,
                                                    professor: { select: { name: true } },
                                                },
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        },
    });

    return (
        <div className="container-fluid px-0">
            <div className="mb-4">
                <h1 className="h2 fw-bold mb-1">Panel de Administración</h1>
                <p className="text-secondary mb-0">Supervisión de uso IA, costos y límites por profesor.</p>
            </div>

            {/* ── Quick actions ───────────────────────────────────────────────── */}
            <div className="d-flex gap-2 mb-4">
                <Link href="/dashboard/admin/usuarios" className="btn btn-outline-primary d-flex align-items-center gap-2">
                    <UserCog size={16} /> Gestión de Usuarios
                </Link>
            </div>

            {/* ── Global Stats ────────────────────────────────────────────────── */}
            <div className="row g-3 mb-4">
                <div className="col-6 col-xl-3">
                    <Card hover={false} className="border-0">
                        <div className="d-flex align-items-start gap-3">
                            <div className="rounded-3 bg-primary-subtle text-primary p-2 flex-shrink-0">
                                <Zap size={20} />
                            </div>
                            <div>
                                <div className="text-secondary small mb-1">Correcciones IA</div>
                                <div className="h4 fw-bold mb-0">{globalCorrections}</div>
                            </div>
                        </div>
                    </Card>
                </div>
                <div className="col-6 col-xl-3">
                    <Card hover={false} className="border-0">
                        <div className="d-flex align-items-start gap-3">
                            <div className="rounded-3 bg-info-subtle text-info p-2 flex-shrink-0">
                                <BarChart2 size={20} />
                            </div>
                            <div>
                                <div className="text-secondary small mb-1">Tokens totales</div>
                                <div className="h4 fw-bold mb-0">{formatTokens(globalPromptTokens + globalCompletionTokens)}</div>
                                <div className="text-secondary" style={{ fontSize: "0.7rem" }}>
                                    E: {formatTokens(globalPromptTokens)} · S: {formatTokens(globalCompletionTokens)}
                                </div>
                            </div>
                        </div>
                    </Card>
                </div>
                <div className="col-6 col-xl-3">
                    <Card hover={false} className="border-0">
                        <div className="d-flex align-items-start gap-3">
                            <div className="rounded-3 bg-success-subtle text-success p-2 flex-shrink-0">
                                <DollarSign size={20} />
                            </div>
                            <div>
                                <div className="text-secondary small mb-1">Costo total est.</div>
                                <div className="h4 fw-bold mb-0">{formatCost(globalCost)}</div>
                                <div className="text-secondary" style={{ fontSize: "0.7rem" }}>USD</div>
                            </div>
                        </div>
                    </Card>
                </div>
                <div className="col-6 col-xl-3">
                    <Card hover={false} className="border-0">
                        <div className="d-flex align-items-start gap-3">
                            <div className="rounded-3 bg-warning-subtle text-warning p-2 flex-shrink-0">
                                <Users size={20} />
                            </div>
                            <div>
                                <div className="text-secondary small mb-1">Costo promedio / corr.</div>
                                <div className="h4 fw-bold mb-0">{formatCost(avgCost)}</div>
                                <div className="text-secondary" style={{ fontSize: "0.7rem" }}>USD por corrección</div>
                            </div>
                        </div>
                    </Card>
                </div>
            </div>

            {/* ── Consumption Charts ──────────────────────────────────────────── */}
            <div className="d-flex justify-content-between align-items-center mb-3">
                <h2 className="h5 fw-semibold mb-0 d-flex align-items-center gap-2">
                    <TrendingUp size={18} />
                    Consumo IA por período
                </h2>
            </div>
            <Card hover={false} className="border-0 mb-4">
                <ConsumptionCharts
                    weekly={chartWeekly}
                    monthly={chartMonthly}
                    annual={chartAnnual}
                />
            </Card>

            {/* ── Professors Table ─────────────────────────────────────────────── */}
            <div className="d-flex justify-content-between align-items-center mb-3">
                <h2 className="h5 fw-semibold mb-0 d-flex align-items-center gap-2">
                    <Users size={18} />
                    Profesores
                    <span className="badge text-bg-secondary">{professors.length}</span>
                </h2>
                <span className="text-secondary small">Click en el lápiz para editar el límite de correcciones</span>
            </div>

            <Card hover={false} className="border-0 mb-4">
                <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0">
                        <thead>
                            <tr>
                                <th>Profesor</th>
                                <th>Correcciones IA</th>
                                <th>Límite correc.</th>
                                <th>Límite tokens</th>
                                <th>Tokens entrada</th>
                                <th>Tokens salida</th>
                                <th>Costo est.</th>
                                <th>Costo prom.</th>
                            </tr>
                        </thead>
                        <tbody>
                            {professorStats.length === 0 && (
                                <tr>
                                    <td colSpan={7} className="text-center text-secondary py-4">
                                        No hay profesores registrados.
                                    </td>
                                </tr>
                            )}
                            {professorStats.map((prof) => {
                                const overLimit =
                                    prof.correctionLimit !== null &&
                                    prof.totalCorrections >= prof.correctionLimit;
                                const avgPerCorr = prof.totalCorrections > 0
                                    ? prof.estimatedCost / prof.totalCorrections
                                    : 0;
                                return (
                                    <tr key={prof.id} className={overLimit ? "table-warning" : ""}>
                                        <td>
                                            <div className="fw-medium">{prof.name}</div>
                                            <div className="text-secondary small">{prof.email}</div>
                                        </td>
                                        <td>
                                            <span
                                                className={`fw-bold ${overLimit ? "text-danger" : ""}`}
                                            >
                                                {prof.totalCorrections}
                                            </span>
                                            {overLimit && (
                                                <span className="badge text-bg-danger ms-2">Límite alcanzado</span>
                                            )}
                                        </td>
                                        <td>
                                            <ProfessorLimitEditor
                                                professorId={prof.id}
                                                field="correctionLimit"
                                                initialValue={prof.correctionLimit}
                                            />
                                        </td>
                                        <td>
                                            <ProfessorLimitEditor
                                                professorId={prof.id}
                                                field="maxTokensPerCorrection"
                                                initialValue={prof.maxTokensPerCorrection}
                                                nullLabel="Default (4096)"
                                                min={256}
                                            />
                                        </td>
                                        <td className="text-secondary small">
                                            {formatTokens(prof.totalPromptTokens)}
                                        </td>
                                        <td className="text-secondary small">
                                            {formatTokens(prof.totalCompletionTokens)}
                                        </td>
                                        <td className="fw-medium">
                                            {formatCost(prof.estimatedCost)}
                                        </td>
                                        <td className="text-secondary small">
                                            {prof.totalCorrections > 0 ? formatCost(avgPerCorr) : "—"}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </Card>

            {/* ── Trace Log ────────────────────────────────────────────────────── */}
            <div className="d-flex justify-content-between align-items-center mb-3">
                <h2 className="h5 fw-semibold mb-0 d-flex align-items-center gap-2">
                    <Clock size={18} />
                    Registro de Correcciones IA
                    <span className="badge text-bg-secondary">últimas 150</span>
                </h2>
            </div>

            <Card hover={false} className="border-0">
                <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0" style={{ fontSize: "0.85rem" }}>
                        <thead>
                            <tr>
                                <th>Fecha</th>
                                <th>Profesor</th>
                                <th>Evaluación / Curso</th>
                                <th>Estudiante</th>
                                <th>Modelo</th>
                                <th>Tokens E</th>
                                <th>Tokens S</th>
                                <th>Costo est.</th>
                                <th>Tiempo</th>
                                <th>Estado</th>
                            </tr>
                        </thead>
                        <tbody>
                            {recentTraces.length === 0 && (
                                <tr>
                                    <td colSpan={10} className="text-center text-secondary py-4">
                                        No hay correcciones registradas.
                                    </td>
                                </tr>
                            )}
                            {recentTraces.map((trace) => {
                                const submission = trace.gradingDetail?.grading?.submission;
                                const cost = estimateCost(trace.modelUsed, trace.promptTokens, trace.completionTokens);
                                const fecha = trace.createdAt
                                    ? new Date(trace.createdAt).toLocaleString("es-CL", {
                                          day: "2-digit",
                                          month: "2-digit",
                                          year: "2-digit",
                                          hour: "2-digit",
                                          minute: "2-digit",
                                      })
                                    : "—";
                                return (
                                    <tr key={trace.id}>
                                        <td className="text-secondary text-nowrap">{fecha}</td>
                                        <td className="fw-medium">
                                            {submission?.assessment.course.professor.name ?? "—"}
                                        </td>
                                        <td>
                                            <div>{submission?.assessment.title ?? "—"}</div>
                                            <div className="text-secondary small">
                                                {submission?.assessment.course.name ?? "—"}
                                            </div>
                                        </td>
                                        <td>{submission?.student.name ?? "—"}</td>
                                        <td>
                                            <span
                                                className={`app-soft-badge ${modelBadgeClass(trace.modelUsed)}`}
                                                style={{ fontSize: "0.75rem" }}
                                            >
                                                {modelLabel(trace.modelUsed)}
                                            </span>
                                        </td>
                                        <td className="text-secondary">{formatTokens(trace.promptTokens)}</td>
                                        <td className="text-secondary">{formatTokens(trace.completionTokens)}</td>
                                        <td className="fw-medium">{formatCost(cost)}</td>
                                        <td className="text-secondary">
                                            {trace.executionTimeMs > 0
                                                ? `${(trace.executionTimeMs / 1000).toFixed(1)}s`
                                                : "—"}
                                        </td>
                                        <td>
                                            {trace.gradingDetail?.grading && (
                                                <span
                                                    className="app-soft-badge bg-secondary-subtle text-secondary"
                                                    style={{ fontSize: "0.75rem" }}
                                                >
                                                    {statusLabel(trace.gradingDetail.grading.status)}
                                                </span>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </Card>
        </div>
    );
}
