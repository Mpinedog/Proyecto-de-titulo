import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { Card } from "@/components/common";
import { ACTIVITY_ACTIONS, ACTIVITY_GROUP_LABELS, activityLabel, isActivityAction } from "@/lib/activity";
import { AdminTabs } from "../AdminTabs";
import {
    activityQuery,
    buildActivityWhere,
    describeDetails,
    formatChile,
    parseActivityFilters,
    summaryRange,
    timeAgo,
} from "../activityView";

// 27-nov-2026: actividad de los usuarios (tabla activity_events, ver
// src/lib/activity.ts): cuándo entra cada uno, cuántas pruebas corrige y qué
// hace. Arriba, un resumen por persona en el período; abajo, el registro
// completo con filtros. El registro empieza el 27-nov-2026: antes no se guardaba.

const PAGE_SIZE = 50;
const SUMMARY_DAYS = 30;

const GROUP_BADGE: Record<string, string> = {
    acceso: "bg-secondary-subtle text-secondary-emphasis",
    cursos: "bg-info-subtle text-info-emphasis",
    evaluaciones: "bg-primary-subtle text-primary-emphasis",
    correccion: "bg-success-subtle text-success-emphasis",
    admin: "bg-warning-subtle text-warning-emphasis",
};

export default async function ActividadPage({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") redirect("/inicio");

    const params = await searchParams;
    const filters = parseActivityFilters(params);
    const where = buildActivityWhere(filters);
    const pageParam = Number(Array.isArray(params.pagina) ? params.pagina[0] : params.pagina);
    const page = Number.isFinite(pageParam) && pageParam > 1 ? Math.floor(pageParam) : 1;

    // Período del resumen: el del filtro de fechas o los últimos 30 días.
    const { from: summaryFrom, to: summaryTo } = summaryRange(filters, SUMMARY_DAYS);
    const periodLabel = filters.desde || filters.hasta
        ? `${filters.desde ?? "el inicio"} a ${filters.hasta ?? "hoy"}`
        : `los últimos ${SUMMARY_DAYS} días`;

    const [staff, perAction, lastEvents, total, rows, uploads] = await Promise.all([
        prisma.user.findMany({
            where: { role: { in: ["PROFESSOR", "ADMIN"] } },
            select: { id: true, name: true, email: true, role: true, lastSeenAt: true, createdAt: true },
            orderBy: [{ lastSeenAt: { sort: "desc", nulls: "last" } }, { name: "asc" }],
        }),
        prisma.activityEvent.groupBy({
            by: ["userId", "action"],
            where: { userId: { not: null }, createdAt: { gte: summaryFrom, lt: summaryTo } },
            _count: { _all: true },
        }),
        prisma.activityEvent.findMany({
            where: { userId: { not: null }, action: { notIn: ["session.visit", "auth.login", "auth.logout", "auth.login_failed"] } },
            distinct: ["userId"],
            orderBy: { createdAt: "desc" },
            select: { userId: true, action: true, createdAt: true },
        }),
        prisma.activityEvent.count({ where }),
        prisma.activityEvent.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * PAGE_SIZE,
            take: PAGE_SIZE,
            select: {
                id: true,
                createdAt: true,
                action: true,
                email: true,
                ip: true,
                details: true,
                courseId: true,
                assessmentId: true,
                submissionId: true,
                user: { select: { id: true, name: true, role: true } },
            },
        }),
        // El ingreso guarda cuántos exámenes subió en el detalle: se suman acá.
        prisma.activityEvent.findMany({
            where: { action: "submissions.uploaded", userId: { not: null }, createdAt: { gte: summaryFrom, lt: summaryTo } },
            select: { userId: true, details: true },
        }),
    ]);
    const uploadedBy = new Map<string, number>();
    for (const e of uploads) {
        const d = e.details as Record<string, unknown> | null;
        const n = typeof d?.count === "number" ? d.count : 0;
        uploadedBy.set(e.userId!, (uploadedBy.get(e.userId!) ?? 0) + n);
    }

    // Nombres de cursos y evaluaciones mencionados (los borrados salen del detalle guardado).
    const courseIds = [...new Set(rows.map((r) => r.courseId).filter((x): x is string => !!x))];
    const assessmentIds = [...new Set(rows.map((r) => r.assessmentId).filter((x): x is string => !!x))];
    const [courses, assessments] = await Promise.all([
        courseIds.length ? prisma.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, name: true } }) : [],
        assessmentIds.length
            ? prisma.assessment.findMany({ where: { id: { in: assessmentIds } }, select: { id: true, title: true, course: { select: { name: true } } } })
            : [],
    ]);
    const courseName = new Map(courses.map((c) => [c.id, c.name]));
    const assessmentInfo = new Map(assessments.map((a) => [a.id, a]));

    // Resumen por persona.
    const counts = new Map<string, Record<string, number>>();
    for (const g of perAction) {
        if (!g.userId) continue;
        const m = counts.get(g.userId) ?? {};
        m[g.action] = g._count._all;
        counts.set(g.userId, m);
    }
    const lastAction = new Map(lastEvents.map((e) => [e.userId!, e]));
    const c = (userId: string, ...actions: string[]) => actions.reduce((sum, a) => sum + (counts.get(userId)?.[a] ?? 0), 0);

    const selectedUser = filters.usuario ? staff.find((u) => u.id === filters.usuario) : undefined;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const hasFilters = Object.values(filters).some(Boolean);
    const failedLogins = perAction.filter((g) => g.action === "auth.login_failed").reduce((s, g) => s + g._count._all, 0);
    const unknownFailed = await prisma.activityEvent.count({
        where: { action: "auth.login_failed", userId: null, createdAt: { gte: summaryFrom, lt: summaryTo } },
    });

    return (
        <div className="container-fluid px-0">
            <div className="mb-3">
                <h1 className="h2 fw-bold mb-1">Panel de Administración</h1>
                <p className="text-secondary mb-0">Quién entra a Mateo, cuándo, cuántas pruebas corrige y qué hace.</p>
            </div>

            <AdminTabs active="actividad" />

            {/* ── Resumen por persona ────────────────────────────────────────── */}
            <Card hover={false} className="border-0 mb-4" padding="none">
                <div className="px-3 pt-3 pb-2 d-flex flex-wrap align-items-baseline gap-2">
                    <h2 className="h6 fw-bold mb-0">Usuarios</h2>
                    <span className="small text-secondary">Conteos de {periodLabel}. Clic en una fila para ver solo lo de esa persona.</span>
                </div>
                <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0" style={{ fontSize: "0.85rem" }}>
                        <thead>
                            <tr>
                                <th>Usuario</th>
                                <th>Último acceso</th>
                                <th className="text-end" title="Inicios de sesión y vueltas a la app tras 30 min o más sin actividad">Entradas</th>
                                <th className="text-end" title="Pruebas corregidas con IA (una por una o en lote)">Corregidas IA</th>
                                <th className="text-end" title="Correcciones revisadas o publicadas, y puntajes editados a mano">Revisadas</th>
                                <th className="text-end">Exámenes ingresados</th>
                                <th>Última acción</th>
                            </tr>
                        </thead>
                        <tbody>
                            {staff.map((u) => {
                                const last = lastAction.get(u.id);
                                const selected = filters.usuario === u.id;
                                return (
                                    <tr key={u.id} className={selected ? "table-active" : undefined}>
                                        <td>
                                            <Link href={`/admin/actividad${activityQuery({ ...filters, usuario: selected ? undefined : u.id })}`} className="fw-semibold text-decoration-none">
                                                {u.name}
                                            </Link>
                                            <span className={`app-soft-badge ms-2 ${u.role === "ADMIN" ? "bg-warning-subtle text-warning-emphasis" : "bg-secondary-subtle text-secondary-emphasis"}`}>
                                                {u.role === "ADMIN" ? "Admin" : "Profesor"}
                                            </span>
                                            <div className="small text-secondary">
                                                {u.email} · <Link href={`/admin/profesores/${u.id}`} className="text-decoration-none">ficha de uso</Link>
                                            </div>
                                        </td>
                                        <td className="text-nowrap" title={u.lastSeenAt ? formatChile(u.lastSeenAt) : undefined}>
                                            {timeAgo(u.lastSeenAt)}
                                        </td>
                                        <td className="text-end">{c(u.id, "auth.login", "session.visit") || <span className="text-secondary">0</span>}</td>
                                        <td className="text-end fw-semibold">{c(u.id, "grading.ai") || <span className="text-secondary fw-normal">0</span>}
                                            {c(u.id, "grading.ai_failed") > 0 && <span className="text-danger small ms-1" title="Correcciones con IA fallidas">({c(u.id, "grading.ai_failed")} fallidas)</span>}
                                        </td>
                                        <td className="text-end">{c(u.id, "grading.reviewed", "grading.published", "grading.scores_edited") || <span className="text-secondary">0</span>}</td>
                                        <td className="text-end">
                                            {uploadedBy.get(u.id) || <span className="text-secondary">0</span>}
                                        </td>
                                        <td className="small">
                                            {last ? <>{activityLabel(last.action)} <span className="text-secondary">· {timeAgo(last.createdAt)}</span></> : <span className="text-secondary">—</span>}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
                {(failedLogins > 0 || unknownFailed > 0) && (
                    <div className="px-3 py-2 small text-secondary border-top">
                        Intentos de inicio de sesión fallidos en {periodLabel}: <strong className="text-body">{failedLogins + unknownFailed}</strong>
                        {unknownFailed > 0 && <> ({unknownFailed} con un correo que no tiene cuenta)</>}.{" "}
                        <Link href={`/admin/actividad${activityQuery({ ...filters, usuario: undefined, tipo: "acceso" })}`}>Ver</Link>
                    </div>
                )}
            </Card>

            {/* ── Filtros ────────────────────────────────────────────────────── */}
            <Card hover={false} className="border-0 mb-3">
                <form className="row g-2 align-items-end" method="get">
                    <div className="col-12 col-md-3">
                        <label htmlFor="f-usuario" className="form-label small mb-1">Usuario</label>
                        <select id="f-usuario" name="usuario" className="form-select form-select-sm" defaultValue={filters.usuario ?? ""}>
                            <option value="">Todos</option>
                            {staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                        </select>
                    </div>
                    <div className="col-6 col-md-2">
                        <label htmlFor="f-tipo" className="form-label small mb-1">Tipo</label>
                        <select id="f-tipo" name="tipo" className="form-select form-select-sm" defaultValue={filters.tipo ?? ""}>
                            <option value="">Todas</option>
                            {Object.entries(ACTIVITY_GROUP_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                    </div>
                    <div className="col-6 col-md-2">
                        <label htmlFor="f-desde" className="form-label small mb-1">Desde</label>
                        <input id="f-desde" type="date" name="desde" className="form-control form-control-sm" defaultValue={filters.desde ?? ""} />
                    </div>
                    <div className="col-6 col-md-2">
                        <label htmlFor="f-hasta" className="form-label small mb-1">Hasta</label>
                        <input id="f-hasta" type="date" name="hasta" className="form-control form-control-sm" defaultValue={filters.hasta ?? ""} />
                    </div>
                    <div className="col-6 col-md-3 d-flex gap-2">
                        <button type="submit" className="btn btn-primary btn-sm flex-grow-1">Filtrar</button>
                        {hasFilters && <Link href="/admin/actividad" className="btn btn-outline-secondary btn-sm">Limpiar</Link>}
                    </div>
                </form>
            </Card>

            {/* ── Registro ───────────────────────────────────────────────────── */}
            <div className="d-flex flex-wrap gap-3 align-items-center mb-2 small">
                <span>
                    <strong>{total}</strong> {total === 1 ? "acción" : "acciones"}
                    {selectedUser && <> de <strong>{selectedUser.name}</strong></>}
                </span>
                <span className="text-secondary">Hora de Chile. El registro empezó el 27-nov-2026.</span>
            </div>
            <Card hover={false} className="border-0" padding="none">
                <div className="table-responsive">
                    <table className="table align-middle mb-0" style={{ fontSize: "0.82rem" }}>
                        <thead>
                            <tr>
                                <th>Fecha</th>
                                <th>Usuario</th>
                                <th>Acción</th>
                                <th>Dónde</th>
                                <th>Detalle</th>
                                <th>IP</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.length === 0 && (
                                <tr>
                                    <td colSpan={6} className="text-center text-secondary py-4">No hay actividad con estos filtros.</td>
                                </tr>
                            )}
                            {rows.map((r) => {
                                const group = isActivityAction(r.action) ? ACTIVITY_ACTIONS[r.action].group : "acceso";
                                const saved = (r.details && typeof r.details === "object" && !Array.isArray(r.details) ? r.details : {}) as Record<string, unknown>;
                                const a = r.assessmentId ? assessmentInfo.get(r.assessmentId) : undefined;
                                const assessmentTitle = a?.title ?? (r.assessmentId && typeof saved.title === "string" ? `${saved.title} (borrada)` : null);
                                const course = a?.course.name
                                    ?? (r.courseId ? courseName.get(r.courseId) ?? (typeof saved.name === "string" ? `${saved.name} (borrado)` : null) : null);
                                return (
                                    <tr key={r.id}>
                                        <td className="text-secondary text-nowrap">{formatChile(r.createdAt)}</td>
                                        <td className="text-nowrap">
                                            {r.user ? (
                                                <Link href={`/admin/actividad${activityQuery({ ...filters, usuario: r.user.id })}`} className="text-decoration-none">{r.user.name}</Link>
                                            ) : (
                                                <span className="text-secondary">{r.email ?? "—"}</span>
                                            )}
                                        </td>
                                        <td>
                                            <span className={`app-soft-badge ${GROUP_BADGE[group] ?? ""}`}>{activityLabel(r.action)}</span>
                                        </td>
                                        <td>
                                            {assessmentTitle && (
                                                <div>
                                                    {a && r.submissionId ? (
                                                        <Link href={`/evaluaciones/${r.assessmentId}/revisar/${r.submissionId}`}>{assessmentTitle}</Link>
                                                    ) : a ? (
                                                        <Link href={`/evaluaciones/${r.assessmentId}`}>{assessmentTitle}</Link>
                                                    ) : assessmentTitle}
                                                </div>
                                            )}
                                            {course && <div className="text-secondary small">{course}</div>}
                                            {!assessmentTitle && !course && <span className="text-secondary">—</span>}
                                        </td>
                                        <td className="small">{describeDetails(r.action, r.details) || <span className="text-secondary">—</span>}</td>
                                        <td className="text-secondary small text-nowrap">{r.ip ?? ""}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </Card>

            {pages > 1 && (
                <nav className="d-flex justify-content-between align-items-center mt-3 small">
                    <span className="text-secondary">Página {page} de {pages}</span>
                    <div className="d-flex gap-2">
                        {page > 1 && <Link className="btn btn-outline-secondary btn-sm" href={`/admin/actividad${activityQuery({ ...filters, pagina: page - 1 })}`}>Anterior</Link>}
                        {page < pages && <Link className="btn btn-outline-secondary btn-sm" href={`/admin/actividad${activityQuery({ ...filters, pagina: page + 1 })}`}>Siguiente</Link>}
                    </div>
                </nav>
            )}
        </div>
    );
}
