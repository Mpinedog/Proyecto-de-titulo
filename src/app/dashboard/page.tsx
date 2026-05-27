import Link from "next/link";
import { ArrowRight, Clock, FileText, Plus, TrendingUp } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Card, Button } from "@/components/common";
import { formatDate, formatTime, formatStudentName, getExamStatus, parseScore, type DashboardRecord } from "@/lib/dashboard-data";

function statusClass(status: string) {
    if (status === "Completado") return "bg-success-subtle text-success";
    if (status === "Procesando") return "bg-primary-subtle text-primary";
    return "bg-warning-subtle text-warning";
}

function buildStats(records: DashboardRecord[]) {
    const scoredRecords = records
        .map((record) => parseScore(record.textoExtraido))
        .filter((score): score is number => score !== null);

    const averageScore = scoredRecords.length === 0
        ? 0
        : scoredRecords.reduce((total, score) => total + score, 0) / scoredRecords.length;

    return [
        { label: "Examenes Totales", value: String(records.length), icon: FileText, tone: "primary" },
        { label: "Procesados Hoy", value: String(records.filter((record) => record.createdAt.toDateString() === new Date().toDateString()).length), icon: TrendingUp, tone: "success" },
        { label: "Promedio General", value: `${averageScore.toFixed(1)}`, icon: TrendingUp, tone: "info" },
        { label: "En Cola", value: String(records.length - scoredRecords.length), icon: Clock, tone: "warning" },
    ];
}

export default async function Dashboard() {
    const records = (await prisma.ocrRecord.findMany({
        include: {
            course: true,
            evaluation: true,
        },
        orderBy: { createdAt: "desc" },
    })) as DashboardRecord[];

    const stats = buildStats(records);
    const recentExams = records.slice(0, 3).map((record) => ({
        id: record.id,
        course: record.course.name,
        student: formatStudentName(record),
        date: formatDate(record.createdAt),
        time: formatTime(record.createdAt),
        status: getExamStatus(record.textoExtraido),
    }));

    const activityRows = records.slice(0, 3).map((record) => {
        const status = getExamStatus(record.textoExtraido);
        return {
            time: formatTime(record.createdAt),
            event: `${status === "Completado" ? "OCR de" : "Revision pendiente de"} ${record.course.name} - ${record.evaluation.name}`,
            status,
        };
    });

    return (
        <div className="container-fluid px-0">
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 mb-4">
                <div>
                    <h1 className="h2 fw-bold mb-1">Dashboard</h1>
                    <p className="text-secondary mb-0">Resumen general de escaneo, transcripcion y evaluacion IA.</p>
                </div>
                <Link href="/dashboard/nuevo-escaneo" className="text-decoration-none">
                    <Button className="d-inline-flex align-items-center gap-2">
                        <Plus size={16} />
                        Nuevo escaneo
                    </Button>
                </Link>
            </div>

            <div className="row g-3 mb-4">
                {stats.map((stat) => {
                    const Icon = stat.icon;
                    return (
                        <div className="col-12 col-md-6 col-xl-3" key={stat.label}>
                            <Card className="app-stat border-0">
                                <div className="d-flex justify-content-between align-items-start">
                                    <div>
                                        <p className="text-secondary mb-1 small">{stat.label}</p>
                                        <h3 className="fw-bold mb-0">{stat.value}</h3>
                                    </div>
                                    <div className={`p-2 rounded-3 bg-${stat.tone}-subtle text-${stat.tone}`}>
                                        <Icon size={18} />
                                    </div>
                                </div>
                            </Card>
                        </div>
                    );
                })}
            </div>

            <Card className="border-0 mb-4">
                <div className="d-flex justify-content-between align-items-center mb-3">
                    <h2 className="h4 fw-semibold mb-0">Examenes Recientes</h2>
                    <Link href="/dashboard/mis-examenes" className="text-decoration-none small fw-semibold d-inline-flex align-items-center gap-1">
                        Ver todos <ArrowRight size={14} />
                    </Link>
                </div>
                <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0">
                        <thead>
                            <tr>
                                <th>Curso</th>
                                <th>Estudiante</th>
                                <th>Fecha</th>
                                <th>Estado</th>
                            </tr>
                        </thead>
                        <tbody>
                            {recentExams.map((exam) => (
                                <tr key={exam.id}>
                                    <td className="fw-medium">{exam.course}</td>
                                    <td>{exam.student}</td>
                                    <td>{exam.date}</td>
                                    <td>
                                        <span className={`app-soft-badge ${statusClass(exam.status)}`}>{exam.status}</span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>

            <div className="row g-3">
                <div className="col-12 col-lg-4">
                    <Card className="border-0">
                        <h3 className="h5 fw-semibold">Acciones Rapidas</h3>
                        <p className="text-secondary small">Tareas frecuentes para el equipo docente.</p>
                        <div className="d-grid gap-2">
                            <Link href="/dashboard/nuevo-escaneo" className="text-decoration-none">
                                <Button variant="secondary" className="w-100">Escanear prueba</Button>
                            </Link>
                            <Link href="/dashboard/resultados" className="text-decoration-none">
                                <Button variant="secondary" className="w-100">Ver resultados</Button>
                            </Link>
                        </div>
                    </Card>
                </div>
                <div className="col-12 col-lg-8">
                    <Card className="border-0">
                        <h3 className="h5 fw-semibold">Actividad del Sistema</h3>
                        <div className="table-responsive">
                            <table className="table align-middle mb-0">
                                <thead>
                                    <tr>
                                        <th>Hora</th>
                                        <th>Evento</th>
                                        <th>Estado</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {activityRows.map((row) => (
                                        <tr key={`${row.time}-${row.event}`}>
                                            <td>{row.time}</td>
                                            <td>{row.event}</td>
                                            <td>
                                                <span className={`app-soft-badge ${statusClass(row.status)}`}>
                                                    {row.status}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </Card>
                </div>
            </div>
        </div>
    );
}
