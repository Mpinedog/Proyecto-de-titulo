import Link from "next/link";
import { ensureModelCatalog } from "@/lib/bedrockCatalog";
import { redirect } from "next/navigation";
import { Download } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { Card } from "@/components/common";
import { effortLabel, estimateCostUsd, modelBadgeClass, modelLabel, pricePeriods } from "@/lib/models";
import { AdminTabs } from "../AdminTabs";
import { ClickableRow } from "@/components/ClickableRow";
import {
    AGENT_LABELS,
    STATUS_LABELS,
    agentLabel,
    buildWhere,
    executionStatusLabel,
    filtersQuery,
    formatCost,
    formatDateTime,
    formatTokens,
    parseFilters,
    statusBadgeClass,
} from "../executions";

// 27-sep-2026: registro completo de ejecuciones (EvaluationTrace): una fila por
// llamada a un LLM (Agente de pauta, Grader) y por decisión del Router, con
// filtros, totales de lo filtrado y exportación a CSV. El detalle de cada fila
// (prompts, respuesta, razonamiento, costo por componente) está en [id].

const PAGE_SIZE = 50;

export default async function EjecucionesPage({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    // 06-nov-2026: nombres y precios de los modelos de Bedrock (están en la base).
    await ensureModelCatalog();
    const session = await getSession();
    if (!session || session.role !== "ADMIN") redirect("/inicio");

    const params = await searchParams;
    const filters = parseFilters(params);
    const where = buildWhere(filters);
    const pageParam = Number(Array.isArray(params.pagina) ? params.pagina[0] : params.pagina);
    const page = Number.isFinite(pageParam) && pageParam > 1 ? Math.floor(pageParam) : 1;

    const [total, rows, byModel, models, professors] = await Promise.all([
        prisma.evaluationTrace.count({ where }),
        prisma.evaluationTrace.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * PAGE_SIZE,
            take: PAGE_SIZE,
            select: {
                id: true,
                createdAt: true,
                agentRole: true,
                status: true,
                errorMessage: true,
                modelUsed: true,
                thinkingMode: true,
                effort: true,
                temperature: true,
                notes: true,
                promptTokens: true,
                completionTokens: true,
                cacheCreationTokens: true,
                cacheReadTokens: true,
                executionTimeMs: true,
                professor: { select: { name: true } },
                assessment: { select: { title: true, course: { select: { name: true } } } },
                submission: { select: { student: { select: { name: true } } } },
                routingPolicy: { select: { label: true } },
            },
        }),
        // Totales de todo lo filtrado (no solo de esta página), por modelo y por
        // tramo de precio (13-dic-2026) para costear con el precio de cada momento.
        Promise.all(
            pricePeriods().map((period) =>
                prisma.evaluationTrace
                    .groupBy({
                        by: ["modelUsed"],
                        where: { AND: [where, { createdAt: { ...(period.from ? { gte: period.from } : {}), ...(period.to ? { lt: period.to } : {}) } }] },
                        _count: { _all: true },
                        _sum: { promptTokens: true, completionTokens: true, cacheCreationTokens: true, cacheReadTokens: true, executionTimeMs: true },
                    })
                    .then((groups) => groups.map((g) => ({ ...g, periodFrom: period.from }))),
            ),
        ).then((byPeriod) => byPeriod.flat()),
        prisma.evaluationTrace.findMany({ distinct: ["modelUsed"], select: { modelUsed: true }, orderBy: { modelUsed: "asc" } }),
        prisma.user.findMany({
            where: { traces: { some: {} } },
            select: { id: true, name: true },
            orderBy: { name: "asc" },
        }),
    ]);

    let totalCost = 0;
    let totalIn = 0;
    let totalOut = 0;
    let totalCacheRead = 0;
    let totalMs = 0;
    for (const g of byModel) {
        const usage = {
            promptTokens: g._sum.promptTokens ?? 0,
            completionTokens: g._sum.completionTokens ?? 0,
            cacheCreationTokens: g._sum.cacheCreationTokens ?? 0,
            cacheReadTokens: g._sum.cacheReadTokens ?? 0,
        };
        totalCost += estimateCostUsd(g.modelUsed, { ...usage, createdAt: g.periodFrom }) ?? 0;
        totalIn += usage.promptTokens + usage.cacheCreationTokens + usage.cacheReadTokens;
        totalOut += usage.completionTokens;
        totalCacheRead += usage.cacheReadTokens;
        totalMs += g._sum.executionTimeMs ?? 0;
    }
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const hasFilters = Object.values(filters).some(Boolean);

    return (
        <div className="container-fluid px-0">
            <div className="mb-3">
                <h1 className="h2 fw-bold mb-1">Panel de Administración</h1>
                <p className="text-secondary mb-0">Registro de todas las ejecuciones de IA: agente, modelo, parámetros, tokens, costo y resultado.</p>
            </div>
            <AdminTabs active="ejecuciones" />

            {/* ── Filtros (formulario GET: quedan en la URL) ─────────────────── */}
            <Card hover={false} className="border-0 mb-3">
                <form className="row g-2 align-items-end" method="get">
                    <div className="col-6 col-md-2">
                        <label htmlFor="f-agente" className="form-label small mb-1">Agente</label>
                        <select id="f-agente" name="agente" className="form-select form-select-sm" defaultValue={filters.agente ?? ""}>
                            <option value="">Todos</option>
                            {Object.entries(AGENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                    </div>
                    <div className="col-6 col-md-2">
                        <label htmlFor="f-estado" className="form-label small mb-1">Estado</label>
                        <select id="f-estado" name="estado" className="form-select form-select-sm" defaultValue={filters.estado ?? ""}>
                            <option value="">Todos</option>
                            {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                    </div>
                    <div className="col-6 col-md-2">
                        <label htmlFor="f-modelo" className="form-label small mb-1">Modelo</label>
                        <select id="f-modelo" name="modelo" className="form-select form-select-sm" defaultValue={filters.modelo ?? ""}>
                            <option value="">Todos</option>
                            {models.map((m) => <option key={m.modelUsed} value={m.modelUsed}>{modelLabel(m.modelUsed)}</option>)}
                        </select>
                    </div>
                    <div className="col-6 col-md-2">
                        <label htmlFor="f-profesor" className="form-label small mb-1">Profesor</label>
                        <select id="f-profesor" name="profesor" className="form-select form-select-sm" defaultValue={filters.profesor ?? ""}>
                            <option value="">Todos</option>
                            {professors.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            <option value="ninguno">Sin profesor (pruebas)</option>
                        </select>
                    </div>
                    <div className="col-6 col-md-1">
                        <label htmlFor="f-desde" className="form-label small mb-1">Desde</label>
                        <input id="f-desde" type="date" name="desde" className="form-control form-control-sm" defaultValue={filters.desde ?? ""} />
                    </div>
                    <div className="col-6 col-md-1">
                        <label htmlFor="f-hasta" className="form-label small mb-1">Hasta</label>
                        <input id="f-hasta" type="date" name="hasta" className="form-control form-control-sm" defaultValue={filters.hasta ?? ""} />
                    </div>
                    {filters.evaluacion && <input type="hidden" name="evaluacion" value={filters.evaluacion} />}
                    <div className="col-12 col-md-2 d-flex gap-2">
                        <button type="submit" className="btn btn-primary btn-sm flex-grow-1">Filtrar</button>
                        {hasFilters && <Link href="/admin/ejecuciones" className="btn btn-outline-secondary btn-sm">Limpiar</Link>}
                    </div>
                </form>
                {filters.evaluacion && (
                    <p className="small text-secondary mt-2 mb-0">Filtrando por una evaluación. <Link href={`/admin/ejecuciones${filtersQuery({ ...filters, evaluacion: undefined })}`}>Quitar</Link></p>
                )}
            </Card>

            {/* ── Totales de lo filtrado ─────────────────────────────────────── */}
            <div className="d-flex flex-wrap gap-3 align-items-center mb-3 small">
                <span><strong>{total}</strong> ejecuciones</span>
                <span className="text-secondary">Tokens entrada: <strong className="text-body">{formatTokens(totalIn)}</strong>{totalCacheRead > 0 && <> (caché {formatTokens(totalCacheRead)})</>}</span>
                <span className="text-secondary">Salida: <strong className="text-body">{formatTokens(totalOut)}</strong></span>
                <span className="text-secondary">Costo estimado: <strong className="text-body">{formatCost(totalCost)}</strong> USD</span>
                <span className="text-secondary">Tiempo total: <strong className="text-body">{(totalMs / 60000).toFixed(1)} min</strong></span>
                <a href={`/api/admin/executions/export${filtersQuery(filters)}`} className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-2 ms-auto">
                    <Download size={14} /> Exportar CSV
                </a>
            </div>

            {/* ── Tabla ──────────────────────────────────────────────────────── */}
            <Card hover={false} className="border-0" padding="none">
                <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0" style={{ fontSize: "0.82rem" }}>
                        <thead>
                            <tr>
                                <th>Fecha</th>
                                <th>Agente</th>
                                <th>Estado</th>
                                <th>Modelo y parámetros</th>
                                <th>Profesor</th>
                                <th>Evaluación / alumno</th>
                                <th className="text-end">Entrada</th>
                                <th className="text-end">Salida</th>
                                <th className="text-end">Costo</th>
                                <th className="text-end">Tiempo</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.length === 0 && (
                                <tr>
                                    <td colSpan={10} className="text-center text-secondary py-4">No hay ejecuciones con estos filtros.</td>
                                </tr>
                            )}
                            {rows.map((t) => {
                                const isRouter = t.agentRole === "Router";
                                const cost = isRouter ? null : estimateCostUsd(t.modelUsed, t);
                                const params = [
                                    t.routingPolicy?.label,
                                    t.thinkingMode === "adaptive" ? "razonamiento" : t.thinkingMode === "off" ? "sin razonamiento" : null,
                                    effortLabel(t.effort) ? `esfuerzo ${effortLabel(t.effort)}` : null,
                                    t.temperature != null ? `temp ${t.temperature}` : null,
                                ].filter(Boolean).join(" · ");
                                return (
                                    <ClickableRow key={t.id} href={`/admin/ejecuciones/${t.id}`}>
                                        <td className="text-secondary text-nowrap">{formatDateTime(t.createdAt)}</td>
                                        <td className="text-nowrap">{agentLabel(t.agentRole)}</td>
                                        <td>
                                            <span className={`app-soft-badge ${statusBadgeClass(t.status)}`} title={t.errorMessage ?? undefined}>
                                                {executionStatusLabel(t.status)}
                                            </span>
                                            {t.notes && <span className="ms-1 text-warning" title={t.notes}>●</span>}
                                        </td>
                                        <td>
                                            <span className={`app-soft-badge ${modelBadgeClass(t.modelUsed)}`}>{modelLabel(t.modelUsed)}</span>
                                            {isRouter && <span className="text-secondary ms-1">(elegido)</span>}
                                            {params && <div className="text-secondary small mt-1">{params}</div>}
                                        </td>
                                        <td>{t.professor?.name ?? <span className="text-secondary">—</span>}</td>
                                        <td>
                                            <div>{t.assessment?.title ?? <span className="text-secondary fst-italic">{t.assessment === null && !isRouter ? "Sin evaluación" : "—"}</span>}</div>
                                            <div className="text-secondary small">
                                                {[t.assessment?.course.name, t.submission?.student.name].filter(Boolean).join(" · ") || ""}
                                            </div>
                                        </td>
                                        <td className="text-end text-secondary">
                                            {isRouter ? "—" : formatTokens(t.promptTokens + t.cacheCreationTokens + t.cacheReadTokens)}
                                            {t.cacheReadTokens > 0 && <div className="small">caché {formatTokens(t.cacheReadTokens)}</div>}
                                        </td>
                                        <td className="text-end text-secondary">{isRouter ? "—" : formatTokens(t.completionTokens)}</td>
                                        <td className="text-end fw-medium">{isRouter ? "—" : formatCost(cost)}</td>
                                        <td className="text-end text-secondary text-nowrap">{t.executionTimeMs > 0 ? `${(t.executionTimeMs / 1000).toFixed(1)}s` : "—"}</td>
                                    </ClickableRow>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </Card>

            {/* ── Paginación ─────────────────────────────────────────────────── */}
            {pages > 1 && (
                <div className="d-flex justify-content-between align-items-center mt-3 small">
                    <span className="text-secondary">Página {page} de {pages}</span>
                    <div className="d-flex gap-2">
                        {page > 1 && (
                            <Link href={`/admin/ejecuciones${filtersQuery(filters, { pagina: page - 1 })}`} className="btn btn-outline-secondary btn-sm">Anterior</Link>
                        )}
                        {page < pages && (
                            <Link href={`/admin/ejecuciones${filtersQuery(filters, { pagina: page + 1 })}`} className="btn btn-outline-secondary btn-sm">Siguiente</Link>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
