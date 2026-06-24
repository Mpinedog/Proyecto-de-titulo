import Link from "next/link";
import { BookOpen, FileText, Bell } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { Card } from "@/components/common";

function noteColor(grade: number) {
    if (grade >= 5) return "text-success";
    if (grade >= 4) return "text-warning";
    return "text-danger";
}

function statusLabel(status: string) {
    const m: Record<string, string> = {
        PENDING: "Pendiente", AI_GRADED: "En revisión", HUMAN_AUDITED: "Revisado", PUBLISHED: "Nota disponible",
    };
    return m[status] ?? status;
}

function statusClass(status: string) {
    if (status === "PUBLISHED") return "bg-success-subtle text-success";
    if (status === "HUMAN_AUDITED") return "bg-info-subtle text-info";
    if (status === "AI_GRADED") return "bg-primary-subtle text-primary";
    return "bg-secondary-subtle text-secondary";
}

export default async function StudentDashboard() {
    const session = await getSession();
    if (!session) return null;

    const enrollments = await prisma.enrollment.findMany({
        where: { studentId: session.id },
        include: {
            course: {
                include: {
                    professor: { select: { name: true } },
                    assessments: {
                        include: {
                            submissions: {
                                where: { studentId: session.id },
                                include: {
                                    grading: { select: { id: true, status: true, finalGrade: true, aiGrade: true } },
                                },
                            },
                        },
                    },
                },
            },
        },
    });

    const publishedGradings = enrollments
        .flatMap((e) =>
            e.course.assessments.flatMap((a) =>
                a.submissions
                    .filter((s) => s.grading?.status === "PUBLISHED")
                    .map((s) => ({ submissionId: s.id, courseId: e.courseId, courseName: e.course.name, assessmentTitle: a.title, grade: Number(s.grading?.finalGrade ?? s.grading?.aiGrade ?? 0) })),
            ),
        );

    return (
        <div>
            <div className="mb-4">
                <h1 className="h2 fw-bold mb-1">Hola, {session.name.split(" ")[0]}</h1>
                <p className="text-secondary mb-0">Tu portal de evaluaciones y retroalimentación.</p>
            </div>

            {publishedGradings.length > 0 && (
                <div className="alert alert-success d-flex align-items-center gap-2 mb-4">
                    <Bell size={16} />
                    <span><strong>{publishedGradings.length}</strong> nota{publishedGradings.length > 1 ? "s" : ""} nueva{publishedGradings.length > 1 ? "s" : ""} disponible{publishedGradings.length > 1 ? "s" : ""}.</span>
                </div>
            )}

            <h2 className="h5 fw-semibold mb-3">Mis Cursos</h2>
            {enrollments.length === 0 ? (
                <Card className="border-0 text-center py-5">
                    <BookOpen size={40} className="text-secondary mb-2" />
                    <p className="text-secondary mb-0">No estás inscrito en ningún curso.</p>
                </Card>
            ) : (
                <div className="d-flex flex-column gap-4">
                    {enrollments.map((enrollment) => {
                        const course = enrollment.course;
                        return (
                            <Card key={enrollment.id} className="border-0">
                                <div className="d-flex align-items-center gap-3 mb-3">
                                    <div className="rounded-3 bg-primary-subtle text-primary p-2">
                                        <BookOpen size={20} />
                                    </div>
                                    <div>
                                        <h3 className="h6 fw-bold mb-0">{course.name}</h3>
                                        <p className="text-secondary small mb-0">{course.code ?? ""} · Prof. {course.professor.name} · {course.semester}</p>
                                    </div>
                                </div>

                                {course.assessments.length === 0 ? (
                                    <p className="text-secondary small mb-0">Sin evaluaciones creadas.</p>
                                ) : (
                                    <div className="table-responsive">
                                        <table className="table table-sm align-middle mb-0">
                                            <thead>
                                                <tr>
                                                    <th><FileText size={13} className="me-1" />Evaluación</th>
                                                    <th className="text-center">Estado</th>
                                                    <th className="text-center">Nota</th>
                                                    <th className="text-end"><span className="visually-hidden">Acción</span></th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {course.assessments.map((assessment) => {
                                                    const sub = assessment.submissions[0];
                                                    const grading = sub?.grading;
                                                    const grade = grading ? Number(grading.finalGrade ?? grading.aiGrade ?? 0) : null;
                                                    const status = grading?.status ?? (sub ? "PENDING" : null);

                                                    return (
                                                        <tr key={assessment.id}>
                                                            <td className="fw-medium">{assessment.title}</td>
                                                            <td className="text-center">
                                                                {status ? (
                                                                    <span className={`app-soft-badge ${statusClass(status)}`}>{statusLabel(status)}</span>
                                                                ) : (
                                                                    <span className="text-secondary small">Sin entregar</span>
                                                                )}
                                                            </td>
                                                            <td className="text-center">
                                                                {grade !== null && grading?.status === "PUBLISHED" ? (
                                                                    <span className={`fw-bold ${noteColor(grade)}`}>{grade.toFixed(1)}</span>
                                                                ) : "—"}
                                                            </td>
                                                            <td className="text-end">
                                                                {sub && grading?.status === "PUBLISHED" && (
                                                                    <Link href={`/student/evaluacion/${sub.id}`} className="btn btn-outline-primary btn-sm">
                                                                        Ver retroalimentación
                                                                    </Link>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </Card>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
