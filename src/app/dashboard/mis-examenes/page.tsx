import Link from "next/link";
import { Eye, Trash2 } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Card, Button } from "@/components/common";
import { formatDate, formatStudentName, getExamStatus, parseScore, type DashboardRecord } from "@/lib/dashboard-data";

function statusClass(status: string) {
    return status === "Completado" ? "bg-success-subtle text-success" : "bg-primary-subtle text-primary";
}

export default async function MisExamenesPage() {
    const records = (await prisma.ocrRecord.findMany({
        include: {
            course: true,
            evaluation: true,
        },
        orderBy: { createdAt: "desc" },
    })) as DashboardRecord[];

    const data = records.map((record) => {
        const score = parseScore(record.textoExtraido);
        return {
            id: record.id,
            student: formatStudentName(record),
            course: record.course.name,
            evaluation: record.evaluation.name,
            date: formatDate(record.createdAt),
            score: score === null ? "-" : score.toFixed(1),
            status: getExamStatus(record.textoExtraido),
        };
    });

    return (
        <div className="container-fluid px-0">
            <div className="mb-4">
                <h1 className="h2 fw-bold mb-1">Mis Examenes</h1>
                <p className="text-secondary mb-0">Listado general con filtros y acceso rapido a resultados.</p>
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
                            <option>Error</option>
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
                                <th>Evaluacion</th>
                                <th>Fecha</th>
                                <th>Estado</th>
                                <th>Nota</th>
                                <th className="text-end">Acciones</th>
                            </tr>
                        </thead>
                        <tbody>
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
                                    <td>{row.score}</td>
                                    <td className="text-end">
                                        <div className="d-inline-flex gap-2">
                                            <Link href={`/dashboard/resultados/${row.id}`} className="text-decoration-none">
                                                <Button variant="outlined" size="sm"><Eye size={14} /> Ver</Button>
                                            </Link>
                                            <Button variant="secondary" size="sm"><Trash2 size={14} /> Eliminar</Button>
                                        </div>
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
