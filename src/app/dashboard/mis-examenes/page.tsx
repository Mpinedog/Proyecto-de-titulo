export const dynamic = "force-dynamic";

import Link from "next/link";
import { Eye } from "lucide-react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { ownCoursesWhere } from "@/lib/authz";
import { Card, Button } from "@/components/common";
import { formatDate, formatStudentName, getExamStatus, parseNote, type DashboardRecord } from "@/lib/dashboard-data";

function statusClass(status: string) {
    return status === "Completado" ? "bg-success-subtle text-success" : "bg-primary-subtle text-primary";
}

export default async function MisExamenesPage() {
    const session = await getSession();
    if (!session || session.role === "STUDENT") redirect("/login");

    // 26-sep-2026: solo entregas de los cursos del profesor (el ADMIN ve todas).
    const submissions = await prisma.submission.findMany({
        where: { assessment: { course: ownCoursesWhere(session) } },
        include: {
            student: { select: { id: true, name: true, email: true } },
            assessment: {
                include: {
                    course: { select: { id: true, name: true } },
                },
            },
            grading: {
                include: {
                    gradingDetails: {
                        include: {
                            rubricCriteria: { select: { id: true, name: true, maxScore: true } },
                        },
                    },
                },
            },
        },
        orderBy: { submittedAt: "desc" },
    });

    const records = submissions as unknown as DashboardRecord[];

    const data = records.map((record) => {
        const note = parseNote(record);
        return {
            id: record.id,
            student: formatStudentName(record),
            course: record.assessment?.course?.name ?? "—",
            evaluation: record.assessment?.title ?? "—",
            date: formatDate(new Date(record.submittedAt)),
            note: note === null ? "-" : note.toFixed(1),
            status: getExamStatus(record),
        };
    });

    return (
        <div className="container-fluid px-0">
            <div className="mb-4">
                <h1 className="h2 fw-bold mb-1">Mis Exámenes</h1>
                <p className="text-secondary mb-0">Listado general con acceso rápido a resultados.</p>
            </div>

            <Card className="border-0 mb-3">
                <div className="row g-2">
                    <div className="col-md-5">
                        <input className="form-control" placeholder="Buscar por estudiante o curso" />
                    </div>
                    <div className="col-md-4">
                        <select className="form-select" aria-label="Estado" title="Estado">
                            <option>Todos los estados</option>
                            <option>Completado</option>
                            <option>Procesando</option>
                        </select>
                    </div>
                    <div className="col-md-3 text-md-end d-flex align-items-center justify-content-md-end text-secondary small">
                        {data.length} registros
                    </div>
                </div>
            </Card>

            <Card className="border-0">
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
                                <th className="text-end">Acciones</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.length === 0 && (
                                <tr><td colSpan={7} className="text-secondary">Sin exámenes registrados.</td></tr>
                            )}
                            {data.map((row) => (
                                <tr key={row.id}>
                                    <td className="fw-medium">{row.student}</td>
                                    <td>{row.course}</td>
                                    <td>{row.evaluation}</td>
                                    <td>{row.date}</td>
                                    <td>
                                        <span className={`app-soft-badge ${statusClass(row.status)}`}>
                                            {row.status}
                                        </span>
                                    </td>
                                    <td>{row.note}</td>
                                    <td className="text-end">
                                        <Link href={`/dashboard/resultados/${row.id}`} className="text-decoration-none">
                                            <Button variant="outlined" size="sm"><Eye size={14} /> Ver</Button>
                                        </Link>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>
        </div>
    );
}
