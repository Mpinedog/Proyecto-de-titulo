import Link from "next/link";
import { Download } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Card, Button } from "@/components/common";
import { formatDate, formatStudentName, parsePercentage, parseScore, type DashboardRecord } from "@/lib/dashboard-data";

export default async function ResultadosPage() {
    const records = (await prisma.ocrRecord.findMany({
        include: {
            course: true,
            evaluation: true,
        },
        orderBy: { createdAt: "desc" },
    })) as DashboardRecord[];

    const scoredRows = records
        .map((record) => ({
            id: record.id,
            course: record.course.name,
            student: formatStudentName(record),
            date: formatDate(record.createdAt),
            score: parseScore(record.textoExtraido),
            percentage: parsePercentage(record.textoExtraido),
        }))
        .filter((row) => row.score !== null);

    const scoreValues = scoredRows.map((row) => row.score as number);
    const average = scoreValues.length === 0
        ? 0
        : scoreValues.reduce((total, score) => total + score, 0) / scoreValues.length;

    const best = scoreValues.length === 0 ? 0 : Math.max(...scoreValues);
    const worst = scoreValues.length === 0 ? 0 : Math.min(...scoreValues);

    return (
        <div className="container-fluid px-0">
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 mb-4">
                <div>
                    <h1 className="h2 fw-bold mb-1">Resultados y Analisis</h1>
                    <p className="text-secondary mb-0">Seguimiento de rendimiento por curso y estudiante.</p>
                </div>
                <Button><Download size={16} /> Exportar reporte</Button>
            </div>

            <div className="row g-3 mb-3">
                <div className="col-md-3"><Card className="border-0"><div className="text-secondary small">Promedio</div><div className="h3 fw-bold mb-0">{average.toFixed(1)}%</div></Card></div>
                <div className="col-md-3"><Card className="border-0"><div className="text-secondary small">Total evaluados</div><div className="h3 fw-bold mb-0">{scoredRows.length}</div></Card></div>
                <div className="col-md-3"><Card className="border-0"><div className="text-secondary small">Mejor nota</div><div className="h3 fw-bold mb-0">{best}%</div></Card></div>
                <div className="col-md-3"><Card className="border-0"><div className="text-secondary small">Menor nota</div><div className="h3 fw-bold mb-0">{worst}%</div></Card></div>
            </div>

            <Card className="border-0 mb-3">
                <div className="row g-2">
                    <div className="col-md-4"><select className="form-select" aria-label="Curso" title="Curso"><option>Todos los cursos</option><option>Filosofia</option></select></div>
                    <div className="col-md-4"><input className="form-control" type="date" aria-label="Desde" title="Desde" /></div>
                    <div className="col-md-4"><input className="form-control" type="date" aria-label="Hasta" title="Hasta" /></div>
                </div>
            </Card>

            <Card className="border-0">
                <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0">
                        <thead>
                            <tr>
                                <th>Curso</th>
                                <th>Estudiante</th>
                                <th>Fecha</th>
                                <th>Calificacion</th>
                                <th>Porcentaje</th>
                                <th className="text-end">Accion</th>
                            </tr>
                        </thead>
                        <tbody>
                            {scoredRows.map((row) => {
                                const score = row.score ?? 0;
                                const percentage = row.percentage ?? score;

                                return (
                                    <tr key={row.id}>
                                        <td className="fw-medium">{row.course}</td>
                                        <td>{row.student}</td>
                                        <td>{row.date}</td>
                                        <td>{score}/100</td>
                                        <td><span className="app-soft-badge bg-primary-subtle text-primary">{percentage}%</span></td>
                                        <td className="text-end">
                                            <Link href={`/dashboard/resultados/${row.id}`} className="btn btn-outline-primary btn-sm">Ver detalle</Link>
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
