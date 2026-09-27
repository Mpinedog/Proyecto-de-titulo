export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { ownCoursesWhere } from "@/lib/authz";
import { Card } from "@/components/common";
import { ClickableRow } from "@/components/ClickableRow";
import { formatDate, formatStudentName, parseNote, type DashboardRecord } from "@/lib/dashboard-data";

// 27-sep-2026: vista única de entregas. Reemplaza a "Mis exámenes" (todas las
// entregas, con filtros que no funcionaban) y a la antigua "Resultados" (solo
// las calificadas, con indicadores y un "Exportar reporte" que no hacía nada;
// la exportación a Excel está en cada evaluación). Filtros por formulario GET.

const STATUS_OPTIONS = [
    { value: "sin_corregir", label: "Sin corregir" },
    { value: "AI_GRADED", label: "Por revisar" },
    { value: "HUMAN_AUDITED", label: "Revisado" },
    { value: "PUBLISHED", label: "Publicado" },
] as const;

function statusOf(grading: { status: string } | null): { label: string; className: string } {
    const s = grading?.status ?? "PENDING";
    if (s === "AI_GRADED") return { label: "Por revisar", className: "bg-warning-subtle text-warning-emphasis" };
    if (s === "HUMAN_AUDITED") return { label: "Revisado", className: "bg-info-subtle text-info-emphasis" };
    if (s === "PUBLISHED") return { label: "Publicado", className: "bg-success-subtle text-success-emphasis" };
    return { label: "Sin corregir", className: "bg-secondary-subtle text-secondary-emphasis" };
}

export default async function EntregasPage({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") redirect("/login");

    const params = await searchParams;
    const get = (k: string) => {
        const v = params[k];
        const s = (Array.isArray(v) ? v[0] : v)?.trim();
        return s || undefined;
    };
    const q = get("q");
    const curso = get("curso");
    const evaluacion = get("evaluacion");
    const estado = get("estado");

    // Solo entregas de los cursos del profesor (el ADMIN ve todas).
    const where: Prisma.SubmissionWhereInput = {
        assessment: {
            course: ownCoursesWhere(session),
            ...(curso ? { courseId: curso } : {}),
            ...(evaluacion ? { id: evaluacion } : {}),
        },
        ...(estado === "sin_corregir"
            ? { OR: [{ grading: null }, { grading: { status: "PENDING" } }] }
            : estado === "AI_GRADED" || estado === "HUMAN_AUDITED" || estado === "PUBLISHED"
              ? { grading: { status: estado } }
              : {}),
        ...(q
            ? {
                  AND: [{
                      OR: [
                          { student: { name: { contains: q, mode: "insensitive" } } },
                          { student: { rut: { contains: q, mode: "insensitive" } } },
                          { assessment: { title: { contains: q, mode: "insensitive" } } },
                          { assessment: { course: { name: { contains: q, mode: "insensitive" } } } },
                      ],
                  }],
              }
            : {}),
    };

    const [submissions, courses, assessments] = await Promise.all([
        prisma.submission.findMany({
            where,
            include: {
                student: { select: { id: true, name: true, email: true } },
                assessment: { include: { course: { select: { id: true, name: true } } } },
                grading: true,
            },
            orderBy: { submittedAt: "desc" },
        }),
        prisma.course.findMany({ where: ownCoursesWhere(session), select: { id: true, name: true }, orderBy: { name: "asc" } }),
        prisma.assessment.findMany({
            where: { course: ownCoursesWhere(session), ...(curso ? { courseId: curso } : {}) },
            select: { id: true, title: true, course: { select: { name: true } } },
            orderBy: { title: "asc" },
        }),
    ]);

    const rows = submissions.map((sub) => {
        const record = sub as unknown as DashboardRecord;
        return {
            id: sub.id,
            student: formatStudentName(record),
            course: sub.assessment.course.name,
            evaluation: sub.assessment.title,
            date: formatDate(new Date(sub.submittedAt)),
            note: parseNote(record),
            status: statusOf(sub.grading),
        };
    });

    const notes = rows.flatMap((r) => (r.note === null ? [] : [r.note]));
    const average = notes.length > 0 ? notes.reduce((a, b) => a + b, 0) / notes.length : null;
    const approved = notes.filter((n) => n >= 4).length;
    const pendingAudit = submissions.filter((s) => s.grading?.status === "AI_GRADED").length;
    const hasFilters = !!(q || curso || evaluacion || estado);

    return (
        <div className="container-fluid px-0">
            <div className="mb-4">
                <h1 className="h2 fw-bold mb-1">Entregas</h1>
                <p className="text-secondary mb-0">Todas las entregas de tus cursos, con su estado y nota. Haz clic en una fila para ver el detalle.</p>
            </div>

            <div className="row g-3 mb-3">
                <div className="col-6 col-md-3"><Card hover={false} className="border-0"><div className="text-secondary small">Entregas</div><div className="h3 fw-bold mb-0">{rows.length}</div></Card></div>
                <div className="col-6 col-md-3"><Card hover={false} className="border-0"><div className="text-secondary small">Por revisar</div><div className="h3 fw-bold mb-0">{pendingAudit}</div></Card></div>
                <div className="col-6 col-md-3"><Card hover={false} className="border-0"><div className="text-secondary small">Nota promedio</div><div className="h3 fw-bold mb-0">{average !== null ? average.toFixed(1) : "—"}</div></Card></div>
                <div className="col-6 col-md-3"><Card hover={false} className="border-0"><div className="text-secondary small">Aprobadas (nota 4,0 o más)</div><div className="h3 fw-bold mb-0">{notes.length > 0 ? `${approved}/${notes.length}` : "—"}</div></Card></div>
            </div>

            <Card hover={false} className="border-0 mb-3">
                <form className="row g-2 align-items-end" method="get">
                    <div className="col-12 col-md-4">
                        <label htmlFor="f-q" className="form-label small mb-1">Buscar</label>
                        <input id="f-q" name="q" className="form-control form-control-sm" placeholder="Estudiante, RUT, curso o evaluación" defaultValue={q ?? ""} />
                    </div>
                    <div className="col-6 col-md-2">
                        <label htmlFor="f-curso" className="form-label small mb-1">Curso</label>
                        <select id="f-curso" name="curso" className="form-select form-select-sm" defaultValue={curso ?? ""}>
                            <option value="">Todos</option>
                            {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </div>
                    <div className="col-6 col-md-2">
                        <label htmlFor="f-evaluacion" className="form-label small mb-1">Evaluación</label>
                        <select id="f-evaluacion" name="evaluacion" className="form-select form-select-sm" defaultValue={evaluacion ?? ""}>
                            <option value="">Todas</option>
                            {assessments.map((a) => <option key={a.id} value={a.id}>{curso ? a.title : `${a.title} (${a.course.name})`}</option>)}
                        </select>
                    </div>
                    <div className="col-6 col-md-2">
                        <label htmlFor="f-estado" className="form-label small mb-1">Estado</label>
                        <select id="f-estado" name="estado" className="form-select form-select-sm" defaultValue={estado ?? ""}>
                            <option value="">Todos</option>
                            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                    </div>
                    <div className="col-6 col-md-2 d-flex gap-2">
                        <button type="submit" className="btn btn-primary btn-sm flex-grow-1">Filtrar</button>
                        {hasFilters && <Link href="/dashboard/resultados" className="btn btn-outline-secondary btn-sm">Limpiar</Link>}
                    </div>
                </form>
            </Card>

            <Card hover={false} className="border-0" padding="none">
                <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0">
                        <thead>
                            <tr>
                                <th>Estudiante</th>
                                <th>Curso</th>
                                <th>Evaluación</th>
                                <th>Fecha</th>
                                <th>Estado</th>
                                <th>Nota</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.length === 0 && (
                                <tr><td colSpan={6} className="text-secondary text-center py-4">{hasFilters ? "No hay entregas con estos filtros." : "Todavía no hay entregas."}</td></tr>
                            )}
                            {rows.map((row) => (
                                <ClickableRow key={row.id} href={`/dashboard/resultados/${row.id}`}>
                                    <td className="fw-medium">{row.student}</td>
                                    <td>{row.course}</td>
                                    <td>{row.evaluation}</td>
                                    <td>{row.date}</td>
                                    <td><span className={`app-soft-badge ${row.status.className}`}>{row.status.label}</span></td>
                                    <td className={`fw-semibold ${row.note === null ? "text-secondary" : row.note >= 4 ? "text-success" : "text-danger"}`}>
                                        {row.note === null ? "—" : row.note.toFixed(1)}
                                    </td>
                                </ClickableRow>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>
        </div>
    );
}
