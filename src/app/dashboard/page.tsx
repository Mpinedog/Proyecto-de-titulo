import Link from "next/link";
import { BookOpen, Clock, Plus, AlertCircle, Users, ClipboardList, CheckCircle2, ArrowRight } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { PageHeader, Panel, StatCard, EmptyState, SectionHeader } from "@/components/common";

function gradingStatusLabel(status: string) {
    const m: Record<string, string> = {
        PENDING: "Pendiente",
        AI_GRADED: "Listo para auditar",
        HUMAN_AUDITED: "Auditado",
        PUBLISHED: "Publicado",
    };
    return m[status] ?? status;
}

function gradingStatusClass(status: string) {
    if (status === "AI_GRADED") return "bg-warning-subtle text-warning-emphasis";
    if (status === "HUMAN_AUDITED") return "bg-info-subtle text-info-emphasis";
    if (status === "PUBLISHED") return "bg-success-subtle text-success-emphasis";
    return "bg-secondary-subtle text-secondary-emphasis";
}

export default async function Dashboard() {
    const session = await getSession();
    const mine = session?.role === "PROFESSOR" ? { professorId: session.id } : {};

    const courses = await prisma.course.findMany({
        where: mine,
        include: {
            _count: { select: { assessments: true, enrollments: true } },
        },
        orderBy: { name: "asc" },
    });

    const pendingAudits = await prisma.submission.findMany({
        where: {
            grading: { status: "AI_GRADED" },
            ...(session?.role === "PROFESSOR"
                ? { assessment: { course: { professorId: session.id } } }
                : {}),
        },
        include: {
            student: { select: { name: true } },
            assessment: {
                include: { course: { select: { name: true } } },
            },
            grading: { select: { id: true, status: true, aiGrade: true, confidenceScore: true } },
        },
        orderBy: { submittedAt: "desc" },
        take: 10,
    });

    const publishedCount = await prisma.grading.count({
        where: {
            status: "PUBLISHED",
            ...(session?.role === "PROFESSOR"
                ? { submission: { assessment: { course: { professorId: session.id } } } }
                : {}),
        },
    });

    const totalStudents = courses.reduce((acc, c) => acc + c._count.enrollments, 0);
    const totalAssessments = courses.reduce((acc, c) => acc + c._count.assessments, 0);

    return (
        <div className="container-fluid px-0">
            <PageHeader
                eyebrow="Panel docente"
                title={`Hola, ${session?.name?.split(" ")[0] ?? "Profesor"}`}
                subtitle="Gestión académica y corrección asistida por IA."
                actions={
                    <Link href="/dashboard/nuevo-escaneo" className="btn btn-primary btn-sm d-inline-flex align-items-center gap-2">
                        <Plus size={15} /> Nuevo escaneo
                    </Link>
                }
            />

            {/* Indicadores */}
            <div className="row g-3 mb-4">
                <div className="col-6 col-xl-3">
                    <StatCard label="Cursos" value={courses.length} icon={<BookOpen size={18} />} />
                </div>
                <div className="col-6 col-xl-3">
                    <StatCard label="Estudiantes" value={totalStudents} icon={<Users size={18} />} tone="info" />
                </div>
                <div className="col-6 col-xl-3">
                    <StatCard label="Evaluaciones" value={totalAssessments} icon={<ClipboardList size={18} />} tone="neutral" />
                </div>
                <div className="col-6 col-xl-3">
                    <StatCard
                        label="Por auditar"
                        value={pendingAudits.length}
                        hint={publishedCount > 0 ? `${publishedCount} ya publicadas` : undefined}
                        icon={pendingAudits.length > 0 ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
                        tone={pendingAudits.length > 0 ? "warning" : "success"}
                    />
                </div>
            </div>

            {/* Mis cursos */}
            <SectionHeader
                title="Mis cursos"
                action={
                    <Link href="/dashboard/cursos" className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-2">
                        Ver todos <ArrowRight size={14} />
                    </Link>
                }
            />

            {courses.length === 0 ? (
                <div className="app-panel mb-4">
                    <EmptyState
                        icon={<BookOpen size={22} />}
                        title="Todavía no tienes cursos"
                        description="Crea un curso para matricular estudiantes, cargar pautas y empezar a corregir exámenes con IA."
                        action={
                            <Link href="/dashboard/cursos" className="btn btn-primary btn-sm">
                                Crear primer curso
                            </Link>
                        }
                    />
                </div>
            ) : (
                <div className="row g-3 mb-4">
                    {courses.map((course) => (
                        <div key={course.id} className="col-12 col-md-6 col-xl-4">
                            <Link href={`/dashboard/cursos/${course.id}`} className="text-decoration-none d-block h-100">
                                <article className="app-card app-card-link h-100 p-4 d-flex flex-column">
                                    <div className="d-flex justify-content-between align-items-start mb-3">
                                        <span className="app-metric-icon">
                                            <BookOpen size={18} />
                                        </span>
                                        <span className="badge text-bg-secondary">{course.semester}</span>
                                    </div>
                                    <h3 className="h6 fw-semibold mb-1">{course.name}</h3>
                                    <p className="text-secondary small mb-3 font-monospace">{course.code}</p>
                                    <div className="d-flex gap-4 mt-auto pt-3 border-top">
                                        <span className="small text-secondary">
                                            <strong className="text-dark app-num">{course._count.enrollments}</strong> estudiantes
                                        </span>
                                        <span className="small text-secondary">
                                            <strong className="text-dark app-num">{course._count.assessments}</strong> evaluaciones
                                        </span>
                                    </div>
                                </article>
                            </Link>
                        </div>
                    ))}
                </div>
            )}

            {/* Pendientes de auditoría */}
            <Panel
                flush
                title={
                    <span className="d-inline-flex align-items-center gap-2">
                        Pendientes de auditoría
                        {pendingAudits.length > 0 && (
                            <span className="badge text-bg-warning">{pendingAudits.length}</span>
                        )}
                    </span>
                }
                description="Entregas corregidas por la IA que esperan tu revisión."
            >
                {pendingAudits.length === 0 ? (
                    <EmptyState
                        icon={<Clock size={22} />}
                        title="Nada pendiente"
                        description="No hay entregas esperando revisión en este momento."
                    />
                ) : (
                    <div className="table-responsive">
                        <table className="table table-hover align-middle mb-0">
                            <thead>
                                <tr>
                                    <th>Estudiante</th>
                                    <th>Evaluación</th>
                                    <th>Curso</th>
                                    <th>Estado</th>
                                    <th>Conf. IA</th>
                                    <th className="text-end">Acción</th>
                                </tr>
                            </thead>
                            <tbody>
                                {pendingAudits.map((sub) => (
                                    <tr key={sub.id}>
                                        <td className="fw-medium text-dark">{sub.student.name}</td>
                                        <td>{sub.assessment.title}</td>
                                        <td className="text-secondary">{sub.assessment.course.name}</td>
                                        <td>
                                            <span className={`app-soft-badge ${gradingStatusClass(sub.grading?.status ?? "")}`}>
                                                <span className="app-dot" aria-hidden="true" />
                                                {gradingStatusLabel(sub.grading?.status ?? "")}
                                            </span>
                                        </td>
                                        <td>
                                            {sub.grading?.confidenceScore != null ? (
                                                <span className={`small fw-semibold app-num ${sub.grading.confidenceScore >= 0.8 ? "text-success" : "text-warning"}`}>
                                                    {Math.round(sub.grading.confidenceScore * 100)}%
                                                </span>
                                            ) : <span className="text-muted">—</span>}
                                        </td>
                                        <td className="text-end">
                                            <Link
                                                href={`/dashboard/evaluaciones/${sub.assessmentId}/auditar/${sub.id}`}
                                                className="btn btn-outline-primary btn-sm"
                                            >
                                                Auditar
                                            </Link>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Panel>
        </div>
    );
}
