import Link from "next/link";
import { BookOpen, Clock, Plus, AlertCircle } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { Card } from "@/components/common";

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
    if (status === "AI_GRADED") return "bg-warning-subtle text-warning";
    if (status === "HUMAN_AUDITED") return "bg-info-subtle text-info";
    if (status === "PUBLISHED") return "bg-success-subtle text-success";
    return "bg-secondary-subtle text-secondary";
}

export default async function Dashboard() {
    const session = await getSession();

    const courses = await prisma.course.findMany({
        where: session?.role === "PROFESSOR" ? { professorId: session.id } : {},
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

    return (
        <div className="container-fluid px-0">
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 mb-4">
                <div>
                    <h1 className="h2 fw-bold mb-1">
                        Hola, {session?.name?.split(" ")[0] ?? "Profesor"}
                    </h1>
                    <p className="text-secondary mb-0">Panel de gestión académica y corrección IA.</p>
                </div>
            </div>

            {/* Mis Cursos */}
            <div className="d-flex justify-content-between align-items-center mb-3">
                <h2 className="h5 fw-semibold mb-0">Mis Cursos</h2>
                <Link href="/dashboard/cursos" className="btn btn-outline-primary btn-sm d-flex align-items-center gap-2">
                    <Plus size={14} /> Nuevo curso
                </Link>
            </div>

            {courses.length === 0 ? (
                <Card className="border-0 text-center py-5 mb-4">
                    <BookOpen size={40} className="text-secondary mb-2" />
                    <p className="text-secondary mb-2">Sin cursos asignados.</p>
                    <Link href="/dashboard/cursos" className="btn btn-primary btn-sm">Crear primer curso</Link>
                </Card>
            ) : (
                <div className="row g-3 mb-4">
                    {courses.map((course) => (
                        <div key={course.id} className="col-12 col-md-6 col-xl-4">
                            <Link href={`/dashboard/cursos/${course.id}`} className="text-decoration-none">
                                <Card className="border-0 h-100 app-course-card">
                                    <div className="d-flex justify-content-between align-items-start mb-3">
                                        <div className="rounded-3 bg-primary-subtle text-primary p-2">
                                            <BookOpen size={20} />
                                        </div>
                                        <span className="badge text-bg-secondary">{course.semester}</span>
                                    </div>
                                    <h3 className="h6 fw-bold mb-1">{course.name}</h3>
                                    <p className="text-secondary small mb-3">{course.code}</p>
                                    <div className="d-flex gap-3">
                                        <span className="small text-secondary">
                                            <strong className="text-dark">{course._count.enrollments}</strong> estudiantes
                                        </span>
                                        <span className="small text-secondary">
                                            <strong className="text-dark">{course._count.assessments}</strong> evaluaciones
                                        </span>
                                    </div>
                                </Card>
                            </Link>
                        </div>
                    ))}
                </div>
            )}

            {/* Pendientes de Auditoría */}
            <div className="d-flex justify-content-between align-items-center mb-3">
                <h2 className="h5 fw-semibold mb-0 d-flex align-items-center gap-2">
                    <AlertCircle size={18} className="text-warning" />
                    Pendientes de Auditoría
                    {pendingAudits.length > 0 && (
                        <span className="badge text-bg-warning">{pendingAudits.length}</span>
                    )}
                </h2>
            </div>

            <Card className="border-0">
                {pendingAudits.length === 0 ? (
                    <div className="text-center py-4">
                        <Clock size={32} className="text-secondary mb-2" />
                        <p className="text-secondary mb-0">No hay entregas pendientes de revisión.</p>
                    </div>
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
                                        <td className="fw-medium">{sub.student.name}</td>
                                        <td>{sub.assessment.title}</td>
                                        <td className="text-secondary">{sub.assessment.course.name}</td>
                                        <td>
                                            <span className={`app-soft-badge ${gradingStatusClass(sub.grading?.status ?? "")}`}>
                                                {gradingStatusLabel(sub.grading?.status ?? "")}
                                            </span>
                                        </td>
                                        <td>
                                            {sub.grading?.confidenceScore != null ? (
                                                <span className={`small fw-medium ${sub.grading.confidenceScore >= 0.8 ? "text-success" : "text-warning"}`}>
                                                    {Math.round(sub.grading.confidenceScore * 100)}%
                                                </span>
                                            ) : "—"}
                                        </td>
                                        <td className="text-end">
                                            <Link
                                                href={`/dashboard/evaluaciones/${sub.assessmentId}/auditar/${sub.id}`}
                                                className="btn btn-warning btn-sm"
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
            </Card>
        </div>
    );
}
