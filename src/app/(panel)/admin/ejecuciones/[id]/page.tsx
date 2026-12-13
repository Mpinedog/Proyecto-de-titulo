import Link from "next/link";
import { ensureModelCatalog } from "@/lib/bedrockCatalog";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { Card } from "@/components/common";
import { effortLabel, getModel, modelBadgeClass, modelLabel, pricingAt, providerLabel, thinkingLabel } from "@/lib/models";
import { AdminTabs } from "../../AdminTabs";
import { agentLabel, costBreakdown, executionStatusLabel, formatCost, formatDateTime, statusBadgeClass } from "../../executions";

// 27-sep-2026: detalle completo de una ejecución del registro (EvaluationTrace).

function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="col-6 col-md-4 col-xl-3">
            <div className="text-secondary small">{label}</div>
            <div className="fw-medium text-break">{children ?? "—"}</div>
        </div>
    );
}

function TextBlock({ title, text, open = false }: { title: string; text: string | null; open?: boolean }) {
    if (!text) return null;
    return (
        <details className="mb-3" open={open}>
            <summary className="fw-medium small mb-2">{title} <span className="text-secondary fw-normal">({text.length.toLocaleString("es-CL")} caracteres)</span></summary>
            <pre className="bg-light rounded-3 p-3 mb-0 small execution-text">{text}</pre>
        </details>
    );
}

export default async function EjecucionDetallePage({ params }: { params: Promise<{ id: string }> }) {
    // 06-nov-2026: nombres y precios de los modelos de Bedrock (están en la base).
    await ensureModelCatalog();
    const session = await getSession();
    if (!session || session.role !== "ADMIN") redirect("/inicio");

    const { id } = await params;
    const t = await prisma.evaluationTrace.findUnique({
        where: { id },
        include: {
            professor: { select: { name: true, email: true } },
            assessment: { select: { id: true, title: true, course: { select: { name: true } } } },
            submission: { select: { id: true, student: { select: { name: true } } } },
            gradingVersion: { select: { id: true, versionNumber: true, grade: true, totalScore: true } },
            routingPolicy: { select: { label: true, subject: true, source: true } },
        },
    });
    if (!t) notFound();

    // Otras ejecuciones de la misma corrección (Router y Grader de una versión).
    const related = t.gradingVersionId
        ? await prisma.evaluationTrace.findMany({
              where: { gradingVersionId: t.gradingVersionId, id: { not: t.id } },
              select: { id: true, agentRole: true, modelUsed: true, status: true, createdAt: true },
              orderBy: { createdAt: "asc" },
          })
        : [];

    const isRouter = t.agentRole === "Router";
    const model = getModel(t.modelUsed);
    const price = model ? pricingAt(model, t.createdAt) : null;
    const cost = isRouter ? null : costBreakdown(t.modelUsed, t);
    const inputTotal = t.promptTokens + t.cacheCreationTokens + t.cacheReadTokens;

    return (
        <div className="container-fluid px-0">
            <div className="mb-3">
                <h1 className="h2 fw-bold mb-1">Panel de Administración</h1>
                <p className="text-secondary mb-0">Detalle de una ejecución de IA.</p>
            </div>
            <AdminTabs active="ejecuciones" />

            <Link href="/admin/ejecuciones" className="btn btn-link text-decoration-none ps-0 mb-2 d-inline-flex align-items-center gap-2">
                <ArrowLeft size={16} /> Volver a las ejecuciones
            </Link>

            {/* ── Resumen ─────────────────────────────────────────────────────── */}
            <Card hover={false} className="border-0 mb-3">
                <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
                    <h2 className="h5 fw-semibold mb-0">{agentLabel(t.agentRole)}</h2>
                    <span className={`app-soft-badge ${statusBadgeClass(t.status)}`}>{executionStatusLabel(t.status)}</span>
                    <span className={`app-soft-badge ${modelBadgeClass(t.modelUsed)}`}>{modelLabel(t.modelUsed)}</span>
                    <span className="text-secondary small ms-auto">{formatDateTime(t.createdAt)} · id {t.id}</span>
                </div>
                {t.errorMessage && <div className="alert alert-danger py-2 small">{t.errorMessage}</div>}
                {t.notes && <div className="alert alert-warning py-2 small mb-3"><strong>Notas:</strong> {t.notes}</div>}
                {isRouter && (
                    <p className="small text-secondary">
                        El Router es código, no una llamada a un LLM: el modelo es el que eligió para el Grader y no hay tokens ni costo.
                    </p>
                )}

                <div className="row g-3">
                    <Field label="Profesor">{t.professor ? `${t.professor.name}` : null}</Field>
                    <Field label="Evaluación">
                        {t.assessment
                            ? <Link href={`/evaluaciones/${t.assessment.id}`}>{t.assessment.title}</Link>
                            : (t.assessmentId ? "Eliminada" : null)}
                    </Field>
                    <Field label="Curso">{t.assessment?.course.name}</Field>
                    <Field label="Alumno">
                        {t.submission && t.assessment
                            ? <Link href={`/evaluaciones/${t.assessment.id}/revisar/${t.submission.id}`}>{t.submission.student.name}</Link>
                            : null}
                    </Field>
                    <Field label="Versión de la corrección">
                        {t.gradingVersion
                            ? `v${t.gradingVersion.versionNumber}${t.gradingVersion.grade != null ? ` · nota ${Number(t.gradingVersion.grade).toFixed(1)}` : ""}`
                            : null}
                    </Field>
                    <Field label="Asignatura (ruta)">{t.routingPolicy ? `${t.routingPolicy.label} (${t.routingPolicy.source})` : null}</Field>
                    <Field label="Proveedor">{model ? providerLabel(model.provider) : "Fuera del catálogo"}</Field>
                    <Field label="Id del modelo"><code>{t.modelUsed}</code></Field>
                </div>
            </Card>

            <div className="row g-3 mb-3">
                {/* ── Parámetros ─────────────────────────────────────────────── */}
                <div className="col-12 col-lg-6">
                    <Card hover={false} className="border-0 h-100">
                        <h2 className="h6 fw-semibold mb-3">Parámetros enviados</h2>
                        <div className="row g-3">
                            <Field label="Razonamiento">{t.thinkingMode ? thinkingLabel(t.thinkingMode) : null}</Field>
                            <Field label="Esfuerzo">{effortLabel(t.effort)}</Field>
                            <Field label="Temperatura">{t.temperature != null ? String(t.temperature) : "no enviada"}</Field>
                            <Field label="Máximo de tokens">{t.maxTokens != null ? t.maxTokens.toLocaleString("es-CL") : null}</Field>
                            <Field label="Tiempo">{t.executionTimeMs > 0 ? `${(t.executionTimeMs / 1000).toFixed(1)} s` : null}</Field>
                        </div>
                    </Card>
                </div>

                {/* ── Tokens y costo ─────────────────────────────────────────── */}
                <div className="col-12 col-lg-6">
                    <Card hover={false} className="border-0 h-100">
                        <h2 className="h6 fw-semibold mb-3">Tokens y costo</h2>
                        {isRouter ? (
                            <p className="text-secondary small mb-0">Sin tokens (el Router no llama a un LLM).</p>
                        ) : (
                            <table className="table table-sm mb-0 small">
                                <thead>
                                    <tr>
                                        <th>Componente</th>
                                        <th className="text-end">Tokens</th>
                                        <th className="text-end">Precio / MTok</th>
                                        <th className="text-end">Costo</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr>
                                        <td>Entrada (sin caché)</td>
                                        <td className="text-end">{t.promptTokens.toLocaleString("es-CL")}</td>
                                        <td className="text-end">{price ? `$${price.input}` : "—"}</td>
                                        <td className="text-end">{formatCost(cost?.input ?? null)}</td>
                                    </tr>
                                    <tr>
                                        <td>Escritura en caché</td>
                                        <td className="text-end">{t.cacheCreationTokens.toLocaleString("es-CL")}</td>
                                        <td className="text-end">{price ? `$${price.cacheWrite}` : "—"}</td>
                                        <td className="text-end">{formatCost(cost?.cacheWrite ?? null)}</td>
                                    </tr>
                                    <tr>
                                        <td>Lectura de caché</td>
                                        <td className="text-end">{t.cacheReadTokens.toLocaleString("es-CL")}</td>
                                        <td className="text-end">{price ? `$${price.cacheRead}` : "—"}</td>
                                        <td className="text-end">{formatCost(cost?.cacheRead ?? null)}</td>
                                    </tr>
                                    <tr>
                                        <td>Salida (incluye razonamiento)</td>
                                        <td className="text-end">{t.completionTokens.toLocaleString("es-CL")}</td>
                                        <td className="text-end">{price ? `$${price.output}` : "—"}</td>
                                        <td className="text-end">{formatCost(cost?.output ?? null)}</td>
                                    </tr>
                                    <tr className="fw-semibold">
                                        <td>Total</td>
                                        <td className="text-end">{(inputTotal + t.completionTokens).toLocaleString("es-CL")}</td>
                                        <td />
                                        <td className="text-end">{formatCost(cost?.total ?? null)}</td>
                                    </tr>
                                </tbody>
                            </table>
                        )}
                        {model?.pricingNote && <p className="text-secondary small mt-2 mb-0">{model.pricingNote}</p>}
                    </Card>
                </div>
            </div>

            {/* ── Contenido ─────────────────────────────────────────────────── */}
            <Card hover={false} className="border-0 mb-3">
                <h2 className="h6 fw-semibold mb-3">{isRouter ? "Decisión del Router" : "Prompts y respuesta"}</h2>
                {isRouter ? (
                    <pre className="bg-light rounded-3 p-3 mb-0 small execution-text">{t.chainOfThought ?? "—"}</pre>
                ) : (
                    <>
                        <TextBlock title="Prompt del sistema" text={t.systemPrompt} />
                        <TextBlock title="Prompt de usuario (los archivos adjuntos no se guardan)" text={t.userPrompt} />
                        <TextBlock title="Respuesta del modelo (cruda)" text={t.rawResponse} open />
                        <TextBlock title="Razonamiento de la corrección (campo del JSON)" text={t.chainOfThought} />
                        <TextBlock title="Razonamiento extendido (resumen del modelo)" text={t.thinking} />
                        {!t.systemPrompt && !t.userPrompt && !t.rawResponse && <p className="text-secondary small mb-0">Esta ejecución no guardó contenido.</p>}
                    </>
                )}
            </Card>

            {related.length > 0 && (
                <Card hover={false} className="border-0">
                    <h2 className="h6 fw-semibold mb-2">Otras ejecuciones de esta corrección</h2>
                    <ul className="list-unstyled mb-0 small">
                        {related.map((r) => (
                            <li key={r.id} className="mb-1">
                                <Link href={`/admin/ejecuciones/${r.id}`}>{agentLabel(r.agentRole)}</Link>
                                {" · "}{modelLabel(r.modelUsed)}{" · "}{executionStatusLabel(r.status)}{" · "}{formatDateTime(r.createdAt)}
                            </li>
                        ))}
                    </ul>
                </Card>
            )}
        </div>
    );
}
