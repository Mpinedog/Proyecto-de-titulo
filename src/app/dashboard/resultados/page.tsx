export const dynamic = "force-dynamic";

import Link from "next/link";
import { Download } from "lucide-react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { ownCoursesWhere } from "@/lib/authz";
import { Card, Button } from "@/components/common";
import { formatDate, formatStudentName, parseNote, parsePercentage, type DashboardRecord } from "@/lib/dashboard-data";

export default async function ResultadosPage() {
    const session = await getSession();
    if (!session || session.role === "STUDENT") redirect("/login");

    // 26-sep-2026: solo entregas de los cursos del profesor (el ADMIN ve todas).
    const submissions = await prisma.submission.findMany({
        where: { assessment: { course: ownCoursesWhere(session) } },
        include: {
            student: { select: { id: true, name: true, email: true } },
            assessment: {
                include: { course: { select: { id: true, name: true } } },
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

    const scoredRows = records
        .map((record) => ({
            id: record.id,
            course: record.assessment?.course?.name ?? "—",
            student: formatStudentName(record),
            date: formatDate(new Date(record.submittedAt)),
            note: parseNote(record),
            percentage: parsePercentage(record),
        }))
        .filter((row) => row.note !== null);

    const notes = scoredRows.map((r) => r.note as number);
    const average = notes.length === 0 ? 0 : notes.reduce((a, b) => a + b, 0) / notes.length;
    const best = notes.length === 0 ? 0 : Math.max(...notes);
    const worst = notes.length === 0 ? 0 : Math.min(...notes);

    return (
        <div className="container-fluid px-0">
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 mb-4">
                <div>
                    <h1 className="h2 fw-bold mb-1">Resultados y Análisis</h1>
                    <p className="text-secondary mb-0">Seguimiento de rendimiento por curso y estudiante.</p>
                </div>
                <Button><Download size={16} /> Exportar reporte</Button>
            </div>

            <div className="row g-3 mb-3">
                <div className="col-md-3"><Card className="border-0"><div className="text-secondary small">Nota promedio</div><div className="h3 fw-bold mb-0">{average > 0 ? average.toFixed(1) : "—"}</div></Card></div>
                <div className="col-md-3"><Card className="border-0"><div className="text-secondary small">Total calificados</div><div className="h3 fw-bold mb-0">{scoredRows.length}</div></Card></div>
                <div className="col-md-3"><Card className="border-0"><div className="text-secondary small">Mejor nota</div><div className="h3 fw-bold mb-0">{notes.length > 0 ? best.toFixed(1) : "—"}</div></Card></div>
                <div className="col-md-3"><Card className="border-0"><div className="text-secondary small">Menor nota</div><div className="h3 fw-bold mb-0">{notes.length > 0 ? worst.toFixed(1) : "—"}</div></Card></div>
            </div>

            <Card className="border-0">
                <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0">
                        <thead>
                            <tr>
                                <th>Curso</th>
                                <th>Estudiante</th>
                                <th>Fecha</th>
                                <th>Nota</th>
                                <th>Porcentaje</th>
                                <th className="text-end">Acción</th>
                            </tr>
                        </thead>
                        <tbody>
                            {scoredRows.length === 0 && (
                                <tr><td colSpan={6} className="text-secondary">Sin resultados calificados.</td></tr>
                            )}
                            {scoredRows.map((row) => (
                                <tr key={row.id}>
                                    <td className="fw-medium">{row.course}</td>
                                    <td>{row.student}</td>
                                    <td>{row.date}</td>
                                    <td className="fw-semibold">{(row.note as number).toFixed(1)}</td>
                                    <td>
                                        <span className="app-soft-badge bg-primary-subtle text-primary">
                                            {row.percentage ?? 0}%
                                        </span>
                                    </td>
                                    <td className="text-end">
                                        <Link href={`/dashboard/resultados/${row.id}`} className="btn btn-outline-primary btn-sm">
                                            Ver detalle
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
