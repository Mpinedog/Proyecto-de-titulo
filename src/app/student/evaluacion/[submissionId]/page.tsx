import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle, AlertCircle, Download, FileText } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { Card } from "@/components/common";
import { effectiveFeedback } from "@/lib/questionFeedback";

function noteColor(grade: number) {
    if (grade >= 5) return "text-success";
    if (grade >= 4) return "text-warning";
    return "text-danger";
}

function pctClass(pct: number) {
    return pct >= 0.5 ? "bg-success-subtle text-success" : "bg-danger-subtle text-danger";
}

export default async function StudentFeedbackPage({ params }: { params: Promise<{ submissionId: string }> }) {
    const { submissionId } = await params;
    const session = await getSession();
    // 10-sep-2026: el ADMIN también puede entrar al portal del estudiante.
    if (!session || (session.role !== "STUDENT" && session.role !== "ADMIN")) redirect("/login");

    const submission = await prisma.submission.findUnique({
        where: { id: submissionId },
        include: {
            student: { select: { id: true, name: true } },
            assessment: {
                include: { course: { select: { id: true, name: true, code: true } } },
            },
            grading: {
                include: {
                    gradingDetails: {
                        include: { rubricCriteria: true },
                    },
                },
            },
        },
    });

    if (!submission) notFound();
    // El ADMIN puede ver la retroalimentación de cualquier entrega (para
    // probar el flujo o revisar el resultado de cualquier alumno); un
    // STUDENT solo puede ver la suya.
    if (session.role === "STUDENT" && submission.studentId !== session.id) redirect("/student");
    if (!submission.grading || submission.grading.status !== "PUBLISHED") redirect("/student");

    const grading = submission.grading;
    const finalScore = Number(grading.finalTotalScore ?? grading.aiTotalScore);
    const maxScore = Number(submission.assessment.maxTotalScore);
    const finalGrade = Number(grading.finalGrade ?? grading.aiGrade ?? 0);
    const feedback = grading.finalGeneralFeedback ?? grading.aiGeneralFeedback;
    const passed = finalGrade >= 4;

    return (
        <div>
            <Link href="/student" className="btn btn-link text-decoration-none ps-0 mb-3 d-inline-flex align-items-center gap-2">
                <ArrowLeft size={16} /> Volver
            </Link>

            <div className="mb-4">
                <h1 className="h2 fw-bold mb-1">{submission.assessment.title}</h1>
                <p className="text-secondary mb-0">{submission.assessment.course.name} — {submission.assessment.course.code}</p>
            </div>

            {/* Grade card */}
            <div className="row g-3 mb-4">
                <div className="col-6 col-md-3">
                    <Card className="border-0 text-center">
                        <div className="small text-secondary mb-1">Nota final</div>
                        <div className={`display-6 fw-bold ${noteColor(finalGrade)}`}>{finalGrade.toFixed(1)}</div>
                        <div className="small mt-1">
                            {passed ? (
                                <span className="text-success d-flex align-items-center justify-content-center gap-1"><CheckCircle size={13} /> Aprobado</span>
                            ) : (
                                <span className="text-danger d-flex align-items-center justify-content-center gap-1"><AlertCircle size={13} /> Reprobado</span>
                            )}
                        </div>
                    </Card>
                </div>
                <div className="col-6 col-md-3">
                    <Card className="border-0 text-center">
                        <div className="small text-secondary mb-1">Puntaje</div>
                        <div className="h3 fw-bold mb-0">{finalScore}<span className="text-secondary fs-6">/{maxScore}</span></div>
                    </Card>
                </div>
                <div className="col-6 col-md-3">
                    <Card className="border-0 text-center">
                        <div className="small text-secondary mb-1">Porcentaje</div>
                        <div className="h3 fw-bold mb-0">{maxScore > 0 ? Math.round((finalScore / maxScore) * 100) : 0}%</div>
                    </Card>
                </div>
                <div className="col-6 col-md-3">
                    <Card className="border-0 text-center">
                        <div className="small text-secondary mb-1">Criterios</div>
                        <div className="h3 fw-bold mb-0">{grading.gradingDetails.length}</div>
                    </Card>
                </div>
            </div>

            {/* Exam file */}
            {submission.fileUrl && (() => {
                const url = submission.fileUrl!;
                const filename = url.split("/").pop() ?? url;
                const isImg = /\.(jpe?g|png|webp)$/i.test(url);
                const isPdf = /\.pdf$/i.test(url);
                return (
                    <Card className="border-0 mb-4">
                        <h2 className="h5 fw-semibold mb-3">Tu prueba</h2>
                        {isImg && (
                            <div className="submission-file-frame mb-3">
                                <Image src={url} alt="Tu prueba" fill unoptimized sizes="100vw" className="submission-file-img" />
                            </div>
                        )}
                        {isPdf && <iframe src={url} title="Tu prueba PDF" className="w-100 rounded-3 mb-3 border-0 submission-file-pdf" />}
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

            {/* General feedback */}
            {feedback && (
                <Card className="border-0 mb-4">
                    <h2 className="h5 fw-semibold mb-2">Retroalimentación general</h2>
                    <p className="text-secondary mb-0">{feedback}</p>
                </Card>
            )}

            {/* Criteria breakdown */}
            {grading.gradingDetails.length > 0 && (
                <Card className="border-0">
                    <h2 className="h5 fw-semibold mb-3">Detalle por criterio</h2>
                    <div className="d-flex flex-column gap-3">
                        {grading.gradingDetails.map((detail) => {
                            const score = Number(detail.finalScore ?? detail.aiScore);
                            const maxS = Number(detail.rubricCriteria.maxScore);
                            const pct = maxS > 0 ? score / maxS : 0;

                            return (
                                <div key={detail.id} className="border rounded-3 p-3">
                                    <div className="d-flex justify-content-between align-items-start mb-2">
                                        <div>
                                            <div className="fw-medium">{detail.rubricCriteria.name}</div>
                                            {detail.rubricCriteria.description && (
                                                <div className="text-secondary small">{detail.rubricCriteria.description}</div>
                                            )}
                                        </div>
                                        <div className="d-flex align-items-center gap-2 flex-shrink-0">
                                            <span className="fw-bold">{score}</span>
                                            <span className="text-secondary">/{maxS}</span>
                                            <span className={`app-soft-badge ${pctClass(pct)}`}>
                                                {Math.round(pct * 100)}%
                                            </span>
                                        </div>
                                    </div>
                                    <div className="progress mb-2" style={{ height: 6 }}>
                                        <div className={`progress-bar ${pct >= 0.5 ? "bg-success" : "bg-danger"}`} style={{ width: `${Math.round(pct * 100)}%` }} role="progressbar" aria-valuenow={Math.round(pct * 100)} aria-valuemin={0} aria-valuemax={100} />
                                    </div>
                                    <p className="text-secondary small mb-0">{effectiveFeedback(detail)}</p>
                                </div>
                            );
                        })}
                    </div>
                </Card>
            )}
        </div>
    );
}
