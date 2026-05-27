import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, Flag } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Card, Button } from "@/components/common";
import { formatStudentName, getExamStatus, parseAnswers, parseGeneralFeedback, parsePercentage, parseScore, type DashboardRecord } from "@/lib/dashboard-data";

function statusTone(status: string) {
    return status === "Correcta" ? "bg-success-subtle text-success" : "bg-warning-subtle text-warning";
}

export default async function ResultadoDetallePage({ params }: { params: { id: string } }) {
    const record = (await prisma.ocrRecord.findUnique({
        where: { id: params.id },
        include: {
            course: true,
            evaluation: true,
        },
    })) as DashboardRecord | null;

    if (!record) {
        notFound();
    }

    const score = parseScore(record.textoExtraido);
    const percentage = parsePercentage(record.textoExtraido);
    const answers = parseAnswers(record.textoExtraido);
    const feedback = parseGeneralFeedback(record.textoExtraido);
    const status = getExamStatus(record.textoExtraido);

    return (
        <div className="container-fluid px-0">
            <Link href="/dashboard/mis-examenes" className="btn btn-link text-decoration-none ps-0 mb-2 d-inline-flex align-items-center gap-2">
                <ArrowLeft size={16} /> Volver
            </Link>

            <Card className="border-0 mb-3">
                <div className="d-flex flex-column flex-md-row justify-content-between gap-3">
                    <div>
                        <h1 className="h3 fw-bold mb-1">{formatStudentName(record)}</h1>
                        <p className="text-secondary mb-0">{record.course.name} - {record.evaluation.name}</p>
                        <small className="text-secondary">Registro #{record.id}</small>
                    </div>
                    <div className="d-flex gap-2">
                        <Button variant="secondary"><Download size={16} /> Descargar</Button>
                        <Button variant="outlined"><Flag size={16} /> Reportar</Button>
                    </div>
                </div>
            </Card>

            <div className="row g-3 mb-3">
                <div className="col-md-4"><Card className="border-0"><div className="small text-secondary">Puntaje</div><div className="h3 fw-bold mb-0">{score === null ? "Pendiente" : `${score}/100`}</div></Card></div>
                <div className="col-md-4"><Card className="border-0"><div className="small text-secondary">Porcentaje</div><div className="h3 fw-bold mb-0">{percentage === null ? "Pendiente" : `${percentage}%`}</div></Card></div>
                <div className="col-md-4"><Card className="border-0"><div className="small text-secondary">Estado</div><div className="h3 fw-bold mb-0">{status}</div></Card></div>
            </div>

            <Card className="border-0 mb-3">
                <h2 className="h5 fw-semibold">Retroalimentacion general</h2>
                <p className="mb-0 text-secondary">{feedback || "Sin retroalimentacion disponible para este registro."}</p>
            </Card>

            <Card className="border-0">
                <h2 className="h5 fw-semibold mb-3">Detalle por pregunta</h2>
                <div className="table-responsive">
                    <table className="table align-middle mb-0">
                        <thead>
                            <tr>
                                <th>Pregunta</th>
                                <th>Respuesta</th>
                                <th>Estado</th>
                                <th>Puntaje</th>
                                <th>Feedback</th>
                            </tr>
                        </thead>
                        <tbody>
                            {answers.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="text-secondary">
                                        El OCR de este registro todavia no tiene respuestas estructuradas.
                                    </td>
                                </tr>
                            ) : (
                                answers.map((answer) => (
                                    <tr key={answer.n}>
                                        <td className="fw-medium">{answer.n}</td>
                                        <td>{answer.text}</td>
                                        <td>
                                            <span className={`app-soft-badge ${statusTone(answer.status)}`}>
                                                {answer.status}
                                            </span>
                                        </td>
                                        <td>{answer.score}</td>
                                        <td>{answer.feedback}</td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </Card>
        </div>
    );
}
