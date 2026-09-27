export const dynamic = "force-dynamic";

import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ClipboardCheck, Download, FileText } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { ownCoursesWhere } from "@/lib/authz";
import { Card, Button } from "@/components/common";
import {
    formatStudentName,
    parseAnswers,
    parseGeneralFeedback,
    parseNote,
    parsePercentage,
    parseScore,
    type DashboardRecord,
} from "@/lib/dashboard-data";

function statusTone(status: string) {
    return status === "Correcta" ? "bg-success-subtle text-success" : "bg-warning-subtle text-warning";
}

function gradingStatusLabel(status: string) {
    const labels: Record<string, string> = {
        PENDING: "Sin corregir",
        AI_GRADED: "Por revisar",
        HUMAN_AUDITED: "Revisado",
        PUBLISHED: "Publicado",
    };
    return labels[status] ?? status;
}

export default async function ResultadoDetallePage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const session = await getSession();
    if (!session || session.role === "STUDENT") redirect("/login");

    // 26-sep-2026: una entrega de otro profesor se trata como inexistente.
    const submission = await prisma.submission.findFirst({
        where: { id, assessment: { course: ownCoursesWhere(session) } },
        include: {
            student: { select: { id: true, name: true, email: true } },
            assessment: { include: { course: { select: { id: true, name: true } } } },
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
    });

    if (!submission) notFound();

    const record = submission as unknown as DashboardRecord;

    const score = parseScore(record);
    const percentage = parsePercentage(record);
    const note = parseNote(record);
    const answers = parseAnswers(record);
    const feedback = parseGeneralFeedback(record);
    const status = submission.grading ? gradingStatusLabel(submission.grading.status) : "Sin corregir";
    const maxScore = submission.assessment ? Number(submission.assessment.maxTotalScore) : 100;

    return (
        <div className="container-fluid px-0">
            <Link href="/dashboard/resultados" className="btn btn-link text-decoration-none ps-0 mb-2 d-inline-flex align-items-center gap-2">
                <ArrowLeft size={16} /> Volver a entregas
            </Link>

            <Card className="border-0 mb-3">
                <div className="d-flex flex-column flex-md-row justify-content-between gap-3">
                    <div>
                        <h1 className="h3 fw-bold mb-1">{formatStudentName(record)}</h1>
                        <p className="text-secondary mb-0">
                            {submission.assessment?.course?.name} — {submission.assessment?.title}
                        </p>
                        <small className="text-secondary">
                            ID: {submission.id.slice(0, 8)}
                        </small>
                    </div>
                    <div className="d-flex gap-2 align-items-start">
                        <Link href={`/dashboard/evaluaciones/${submission.assessmentId}/auditar/${submission.id}`} className="btn btn-primary d-inline-flex align-items-center gap-2">
                            <ClipboardCheck size={16} /> {submission.grading?.status === "AI_GRADED" ? "Revisar" : "Abrir la revisión"}
                        </Link>
                        {submission.fileUrl ? (
                            <a href={submission.fileUrl} download={submission.fileUrl.split("/").pop()} className="btn btn-secondary d-inline-flex align-items-center gap-2">
                                <Download size={16} /> Descargar
                            </a>
                        ) : (
                            <Button variant="secondary" disabled><Download size={16} /> Descargar</Button>
                        )}
                    </div>
                </div>
            </Card>

            <div className="row g-3 mb-3">
                {/* 27-sep-2026: el porcentaje (puntaje sobre el máximo, con el que se
                    calcula la nota) va junto al puntaje; antes era otra tarjeta. */}
                <div className="col-md-4">
                    <Card className="border-0">
                        <div className="small text-secondary">Puntaje</div>
                        <div className="h3 fw-bold mb-0">
                            {score === null ? "—" : `${score}/${maxScore}`}
                            {percentage !== null && <span className="h6 text-secondary fw-normal ms-2">({percentage}% del máximo)</span>}
                        </div>
                    </Card>
                </div>
                <div className="col-md-4">
                    <Card className="border-0">
                        <div className="small text-secondary">Nota</div>
                        <div className={`h3 fw-bold mb-0 ${note !== null && note >= 4 ? "text-success" : note !== null ? "text-danger" : ""}`}>
                            {note === null ? "—" : note.toFixed(1)}
                        </div>
                    </Card>
                </div>
                <div className="col-md-4">
                    <Card className="border-0">
                        <div className="small text-secondary">Estado</div>
                        <div className="h3 fw-bold mb-0">{status}</div>
                    </Card>
                </div>
            </div>

            {submission.fileUrl && (() => {
                const url = submission.fileUrl!;
                const filename = url.split("/").pop() ?? url;
                const isImg = /\.(jpe?g|png|webp)$/i.test(url);
                const isPdf = /\.pdf$/i.test(url);
                return (
                    <Card className="border-0 mb-3">
                        <h2 className="h5 fw-semibold mb-3">Prueba del estudiante</h2>
                        {isImg && (
                            <div className="submission-file-frame mb-3">
                                <Image src={url} alt="Prueba del estudiante" fill unoptimized sizes="100vw" className="submission-file-img" />
                            </div>
                        )}
                        {isPdf && <iframe src={url} title="Prueba PDF" className="w-100 rounded-3 mb-3 border-0 submission-file-pdf" />}
                        {!isImg && !isPdf && (
                            <div className="d-flex align-items-center gap-2 p-3 bg-light rounded-3 mb-3">
                                <FileText size={28} className="text-secondary flex-shrink-0" />
                                <span className="text-secondary small">{filename}</span>
                            </div>
                        )}
                        <a href={url} download={filename} className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-2">
                            <Download size={14} /> Descargar prueba
                        </a>
                    </Card>
                );
            })()}

            <Card className="border-0 mb-3">
                <h2 className="h5 fw-semibold">Retroalimentación general</h2>
                <p className="mb-0 text-secondary">{feedback || "Sin retroalimentación disponible."}</p>
            </Card>

            <Card className="border-0">
                <h2 className="h5 fw-semibold mb-3">Detalle por criterio</h2>
                <div className="table-responsive">
                    <table className="table align-middle mb-0">
                        <thead>
                            <tr>
                                <th>#</th>
                                <th>Criterio</th>
                                <th>Estado</th>
                                <th>Puntaje</th>
                                <th>Retroalimentación</th>
                            </tr>
                        </thead>
                        <tbody>
                            {answers.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="text-secondary">
                                        Sin detalle de criterios para esta entrega.
                                    </td>
                                </tr>
                            ) : (
                                answers.map((answer) => (
                                    <tr key={answer.criteriaId}>
                                        <td className="fw-medium">{answer.n}</td>
                                        <td>{answer.text}</td>
                                        <td>
                                            <span className={`app-soft-badge ${statusTone(answer.status)}`}>
                                                {answer.status}
                                            </span>
                                        </td>
                                        <td>{answer.score}/{answer.maxScore}</td>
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
