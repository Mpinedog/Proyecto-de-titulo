"use client";
import { Fragment, useCallback, useEffect, useState } from "react";
import { AlertTriangle, Pencil, RefreshCw, ScanText } from "lucide-react";
import { Card } from "@/components/common";

// 18-oct-2026: transcripción del examen (Agente de Ingesta) en la consola de
// revisión, al lado del PDF. Human-in-the-Loop en la lectura: antes de
// calificar, el profesor puede volver a transcribir o corregir el texto, y la
// corrección siguiente usa su versión. Ver /api/submissions/[id]/transcription.

type TranscriptionState = {
    twoStep: boolean;
    subjectLabel: string;
    hasFile: boolean;
    transcription: {
        text: string;
        modelLabel: string | null;
        transcribedAt: string | null;
        editedAt: string | null;
        editedBy: string | null;
        usedInLatestGrading: boolean;
    } | null;
};

const MARK = /(\[(?:dudoso|ilegible|tachado)\]|RESULTADO FINAL:)/gi;

function formatDate(value: string | null) {
    return value ? new Date(value).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" }) : "";
}

// Resalta las marcas del transcriptor: lo dudoso o ilegible en amarillo, lo
// tachado en gris y lo que el alumno destacó como respuesta en negrita.
function HighlightedText({ text }: { text: string }) {
    return (
        <>
            {text.split(MARK).map((part, i) => {
                const lower = part.toLowerCase();
                if (lower === "[dudoso]" || lower === "[ilegible]") return <mark key={i} className="bg-warning-subtle px-1 rounded-1">{part}</mark>;
                if (lower === "[tachado]") return <mark key={i} className="bg-secondary-subtle text-secondary px-1 rounded-1">{part}</mark>;
                if (lower === "resultado final:") return <strong key={i}>{part}</strong>;
                return <Fragment key={i}>{part}</Fragment>;
            })}
        </>
    );
}

export function TranscriptionPanel({ submissionId, hasGrading, refreshKey }: {
    submissionId: string;
    hasGrading: boolean;
    // Cambia cuando se vuelve a calificar, para recargar si la corrección usó este texto.
    refreshKey: string | null;
}) {
    const [state, setState] = useState<TranscriptionState | null>(null);
    const [busy, setBusy] = useState<"transcribe" | "save" | null>(null);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState("");
    const [error, setError] = useState("");

    const load = useCallback(async () => {
        const res = await fetch(`/api/submissions/${submissionId}/transcription`);
        const data = await res.json().catch(() => null) as ({ success: boolean; error?: string } & TranscriptionState) | null;
        if (data?.success) setState(data);
        else setError(data?.error ?? "No se pudo cargar la transcripción.");
    }, [submissionId]);

    // Microtask: mismo patrón que la página (react-hooks/set-state-in-effect).
    useEffect(() => { void Promise.resolve().then(load); }, [load, refreshKey]);

    async function send(method: "POST" | "PUT") {
        if (method === "POST" && state?.transcription?.editedAt
            && !window.confirm("La transcripción tiene correcciones tuyas. Si vuelves a transcribir, se pierden. ¿Continuar?")) {
            return;
        }
        setBusy(method === "POST" ? "transcribe" : "save");
        setError("");
        const res = await fetch(`/api/submissions/${submissionId}/transcription`, {
            method,
            headers: { "Content-Type": "application/json" },
            body: method === "PUT" ? JSON.stringify({ text: draft }) : undefined,
        });
        const data = await res.json().catch(() => null) as ({ success: boolean; error?: string } & TranscriptionState) | null;
        if (data?.success) {
            setState(data);
            setEditing(false);
        } else {
            setError(data?.error ?? "No se pudo guardar.");
        }
        setBusy(null);
    }

    if (!state) return null;
    const t = state.transcription;
    // Asignatura en un paso y sin transcripción guardada: no hay nada que mostrar.
    if (!state.twoStep && !t) return null;

    const marks = t ? (t.text.match(/\[(?:dudoso|ilegible)\]/gi) ?? []).length : 0;

    return (
        <Card hover={false} className="border-0 mb-3">
            <div className="d-flex justify-content-between align-items-center gap-2 mb-2 flex-wrap">
                <h2 className="h6 fw-semibold mb-0 d-flex align-items-center gap-2">
                    <ScanText size={16} /> Transcripción del examen
                </h2>
                {t && !editing && (
                    <div className="d-flex gap-2">
                        <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" disabled={!!busy} onClick={() => { setDraft(t.text); setEditing(true); }}>
                            <Pencil size={13} /> Corregir
                        </button>
                        <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" disabled={!!busy || !state.hasFile} onClick={() => void send("POST")}>
                            {busy === "transcribe" ? <span className="spinner-border spinner-border-sm" role="status" /> : <RefreshCw size={13} />}
                            Volver a transcribir
                        </button>
                    </div>
                )}
            </div>

            {error && <div className="alert alert-danger py-2 small mb-2">{error}</div>}

            {!state.twoStep && (
                <p className="small text-secondary mb-2">
                    {state.subjectLabel} corrige en un paso: la IA lee el PDF del examen, no esta transcripción.
                </p>
            )}

            {!t ? (
                <div className="small text-secondary">
                    <p className="mb-2">
                        {state.subjectLabel} corrige en dos pasos: primero se transcribe el examen y la IA corrige sobre ese texto.
                        Al corregir se transcribe solo; si lo transcribes ahora, puedes revisarlo y corregirlo antes.
                    </p>
                    <button type="button" className="btn btn-outline-primary btn-sm d-flex align-items-center gap-2" disabled={!!busy || !state.hasFile} onClick={() => void send("POST")}>
                        {busy === "transcribe" ? <span className="spinner-border spinner-border-sm" role="status" /> : <ScanText size={14} />}
                        Transcribir ahora
                    </button>
                </div>
            ) : (
                <>
                    <div className="small text-secondary mb-2">
                        {t.editedAt
                            ? <>Corregida por <strong>{t.editedBy ?? "el profesor"}</strong> el {formatDate(t.editedAt)}{t.modelLabel && <> (transcripción original de {t.modelLabel})</>}</>
                            : <>Transcrita por {t.modelLabel ?? "la IA"} el {formatDate(t.transcribedAt)}</>}
                        {marks > 0 && <> · {marks} {marks === 1 ? "tramo marcado" : "tramos marcados"} como dudoso o ilegible</>}
                    </div>

                    {hasGrading && !t.usedInLatestGrading && state.twoStep && (
                        <div className="alert alert-warning py-2 small mb-2 d-flex gap-2 align-items-start">
                            <AlertTriangle size={14} className="flex-shrink-0 mt-1" />
                            <span>La corrección vigente no usó esta transcripción. Usa &quot;Re-calificar&quot; para corregir sobre ella.</span>
                        </div>
                    )}

                    {editing ? (
                        <>
                            <textarea
                                className="form-control font-monospace small"
                                style={{ minHeight: "40vh", fontSize: "0.75rem" }}
                                value={draft}
                                onChange={(e) => setDraft(e.target.value)}
                                aria-label="Transcripción del examen"
                            />
                            <div className="d-flex justify-content-end gap-2 mt-2">
                                <button type="button" className="btn btn-outline-secondary btn-sm" disabled={!!busy} onClick={() => setEditing(false)}>Cancelar</button>
                                <button type="button" className="btn btn-primary btn-sm d-flex align-items-center gap-1" disabled={!!busy || !draft.trim()} onClick={() => void send("PUT")}>
                                    {busy === "save" && <span className="spinner-border spinner-border-sm" role="status" />}
                                    Guardar transcripción
                                </button>
                            </div>
                        </>
                    ) : (
                        <pre
                            className="bg-light rounded-2 p-2 mb-2 text-body"
                            style={{ maxHeight: "45vh", overflow: "auto", whiteSpace: "pre-wrap", fontSize: "0.75rem" }}
                        >
                            <HighlightedText text={t.text} />
                        </pre>
                    )}

                    {/* VARIACION_TRANSCRIPCION.md: el modelo casi nunca marca como
                        dudoso lo que lee mal, así que no basta con mirar las marcas. */}
                    <p className="small text-secondary mb-0">
                        Compara con el PDF los resultados que deciden el puntaje: la IA no siempre marca como dudoso lo que lee mal.
                    </p>
                </>
            )}
        </Card>
    );
}
