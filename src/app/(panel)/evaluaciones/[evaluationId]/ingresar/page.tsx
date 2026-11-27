"use client";
import { use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Upload, X, CheckCircle, AlertCircle, FolderOpen, FileText, ImageIcon, UserPlus } from "lucide-react";
import { Card } from "@/components/common";
import { uploadSubmissionFile } from "@/lib/uploadClient";
import { displayStudentEmail, normalizeStudentName, resolveTypedStudent } from "@/lib/studentIdentity";

type Student = { id: string; name: string; email: string };
type Enrollment = { id: string; student: Student };
type Evaluation = {
    id: string;
    title: string;
    course: { id: string; name: string; enrollments: Enrollment[] };
    rubricFileUrl: string | null;
    rubricCriteria: { id: string }[];
    submissions?: ExistingSubmission[];
};

type ExistingSubmission = {
    studentId: string;
    fileUrl: string | null;
    grading: { status: string; finalGrade: string | number | null; aiGrade: string | number | null } | null;
};

const EXISTING_STATUS_TEXT: Record<string, string> = {
    PENDING: "pendiente de corrección",
    AI_GRADED: "corregida por IA",
    HUMAN_AUDITED: "revisada",
    PUBLISHED: "publicada",
};

// 27-sep-2026: texto para avisar que el alumno ya tiene una entrega en esta
// evaluación, antes de reemplazarla (ver /api/records/batch, replaceExisting).
function describeExisting(existing: ExistingSubmission | undefined): string | null {
    if (!existing) return null;
    const g = existing.grading;
    if (!g) return "ya tiene una entrega sin corregir";
    const grade = g.finalGrade ?? g.aiGrade;
    const gradeText = grade != null && g.status !== "PENDING" ? `, nota ${Number(grade).toFixed(1)}` : "";
    return `ya tiene una entrega ${EXISTING_STATUS_TEXT[g.status] ?? g.status}${gradeText}`;
}

// "manual" y "new" (04-nov-2026): el profesor escribió el alumno; "new" es uno
// que no está matriculado y se agrega al curso al ingresar.
type MatchLevel = "rut" | "high" | "low" | "manual" | "new" | "none";
type FileEntry = {
    id: string;
    file: File;
    previewUrl: string | null;
    // 04-nov-2026: el alumno es texto libre. studentText es lo escrito en la
    // columna Alumno; studentId, el matriculado al que corresponde (null si es
    // un alumno nuevo o si falta).
    studentText: string;
    studentId: string | null;
    matchLevel: MatchLevel;
    status: "pending" | "uploading" | "success" | "error";
    message: string;
    createdStudent?: boolean;
    // 27-nov-2026: entrega registrada que queda en la cola de corrección del servidor.
    queuedSubmissionId?: string;
};

// El alumno de una fila: un matriculado, uno nuevo que se crea al ingresar, o
// lo que falta para poder ingresarla. Misma regla que /api/records/batch.
type EntryStudent = { studentId: string } | { newName: string } | { problem: string };

function entryStudent(entry: FileEntry, students: Student[]): EntryStudent {
    if (entry.studentId) return { studentId: entry.studentId };
    const typed = resolveTypedStudent(entry.studentText, students);
    switch (typed.kind) {
        case "enrolled":
            return { studentId: typed.studentId };
        case "new":
            return { newName: typed.name };
        case "ambiguous":
            return { problem: `Hay ${typed.count} alumnos con ese nombre: escribe el correo del que corresponde.` };
        case "invalid":
            return { problem: typed.reason };
        case "empty":
            return { problem: "Escribe el alumno." };
    }
}

// Clave para detectar dos archivos del mismo alumno (matriculado o nuevo).
function entryStudentKey(entry: FileEntry, students: Student[]): string | null {
    const who = entryStudent(entry, students);
    if ("studentId" in who) return who.studentId;
    if ("newName" in who) return `nuevo:${normalizeStudentName(who.newName)}`;
    return null;
}

// ─── Matching logic ───────────────────────────────────────────────────────────

// Canonical normalization applied to BOTH stored names and filenames.
// Strips accents, lowercases, keeps only letters/digits/spaces.
// Mirrors the normalization used at import time so word sets align.
function norm(s: string): string {
    return s
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")   // combining diacritics → gone (á→a, ñ→n)
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")       // slash, dash, dot, etc. → space
        .replace(/\s+/g, " ")
        .trim();
}

// Split CamelCase tokens before normalization: BalbiCapellaro → Balbi Capellaro
function splitCamelCase(s: string): string {
    return s.replace(/([a-z])([A-Z])/g, "$1 $2");
}

// Tokenize a name or filename to a comparable word set
function tokenize(s: string): Set<string> {
    return new Set(
        norm(splitCamelCase(s).replace(/[_\-]/g, " "))
            .split(/\s+/)
            .filter((w) => w.length >= 2),
    );
}

function matchStudent(filename: string, students: Student[]): { student: Student | null; level: MatchLevel } {
    if (students.length === 0) return { student: null, level: "none" };

    const base = filename.replace(/\.[^.]+$/, "");

    // 1. RUT match — strip dots so "12.345.678-5" and "12345678-5" both work
    const rutBase = base.replace(/\./g, "");
    const rutMatch = rutBase.match(/\b(\d{7,8})-?([\dkK])\b/);
    if (rutMatch) {
        const rutKey = `${rutMatch[1]}-${rutMatch[2].toLowerCase()}`;
        const found = students.find((s) => s.email.startsWith(rutKey));
        if (found) return { student: found, level: "rut" };
    }

    // 2a. Word overlap — works for CamelCase / underscore / space separated filenames
    const fileWords = tokenize(base);

    // 2b. Substring search — works for fully-concatenated lowercase filenames
    //     e.g. "balbicapellaroclementeandres" contains "balbi", "capellaro", "clemente"
    //     Use words >= 4 chars to keep false-positive rate low
    const fileFlat = norm(base.replace(/[_\-]/g, ""));

    let best: Student | null = null;
    let bestScore = 0;

    // 26-nov-2026: los números identifican (folio, número de lista). "Folio_04"
    // y "Folio 01" comparten "folio" y quedaban como "Probable": si el archivo
    // y el alumno traen números, tienen que ser los mismos.
    const asNumber = (w: string) => String(Number(w));
    const fileNumbers = new Set([...fileWords].filter((w) => /^\d+$/.test(w)).map(asNumber));

    for (const student of students) {
        const nameWords = [...tokenize(student.name)];

        const nameNumbers = nameWords.filter((w) => /^\d+$/.test(w)).map(asNumber);
        if (fileNumbers.size > 0 && nameNumbers.length > 0 && !nameNumbers.every((n) => fileNumbers.has(n))) continue;

        const wordScore = nameWords.filter((w) => fileWords.has(w)).length / Math.max(nameWords.length, 1);

        const substrHits = nameWords.filter((w) => w.length >= 4 && fileFlat.includes(w)).length;
        const substrScore = substrHits / Math.max(nameWords.length, 1);

        const score = Math.max(wordScore, substrScore);
        if (score > bestScore) {
            bestScore = score;
            best = student;
        }
    }

    if (bestScore >= 0.6) return { student: best, level: "high" };
    if (bestScore >= 0.3) return { student: best, level: "low" };
    return { student: null, level: "none" };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isImage(file: File): boolean {
    return /^image\//i.test(file.type) || /\.(jpg|jpeg|png|webp|gif)$/i.test(file.name);
}

// 30-ago-2026: PDF también se puede calificar directo (Claude lo procesa
// nativo, ver src/lib/grader.ts) — pero no tiene vista previa tipo imagen.
function isGradable(file: File): boolean {
    return isImage(file) || /\.pdf$/i.test(file.name);
}

function makeEntry(file: File, students: Student[]): FileEntry {
    const { student, level } = matchStudent(file.name, students);
    return {
        id: `${file.name}-${file.size}-${Date.now()}`,
        file,
        previewUrl: isImage(file) ? URL.createObjectURL(file) : null,
        studentText: student?.name ?? "",
        studentId: student?.id ?? null,
        matchLevel: level,
        status: "pending",
        message: "",
    };
}

const MATCH_BADGE: Record<MatchLevel, { label: string; cls: string }> = {
    rut:  { label: "RUT",       cls: "bg-success-subtle text-success" },
    high: { label: "Nombre",    cls: "bg-success-subtle text-success" },
    low:  { label: "Probable",  cls: "bg-warning-subtle text-warning" },
    manual: { label: "Escrito", cls: "bg-secondary-subtle text-secondary" },
    new:  { label: "Nuevo",     cls: "bg-info-subtle text-info" },
    none: { label: "Sin match", cls: "bg-danger-subtle text-danger" },
};

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function IngresarPage({ params }: { params: Promise<{ evaluationId: string }> }) {
    const { evaluationId } = use(params);
    const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
    const [loading, setLoading] = useState(true);
    const [files, setFiles] = useState<FileEntry[]>([]);
    const [dragging, setDragging] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [queuedCount, setQueuedCount] = useState(0);

    const inputFilesRef = useRef<HTMLInputElement>(null);
    const inputFolderRef = useRef<HTMLInputElement>(null);

    // Attach webkitdirectory to folder input via ref (not a standard React prop)
    useEffect(() => {
        if (inputFolderRef.current) {
            inputFolderRef.current.setAttribute("webkitdirectory", "");
        }
    }, []);

    const loadEvaluation = useCallback(async () => {
        try {
            const r = await fetch(`/api/evaluations/${evaluationId}`);
            const d = await r.json() as { success: boolean; evaluation?: Evaluation };
            if (d.success && d.evaluation) setEvaluation(d.evaluation);
        } catch {
            // se muestra "sin datos" más abajo
        } finally {
            setLoading(false);
        }
    }, [evaluationId]);

    useEffect(() => {
        void loadEvaluation();
    }, [loadEvaluation]);

    const students: Student[] = (evaluation?.course.enrollments ?? []).map((e) => e.student);
    const existingByStudent = new Map(
        (evaluation?.submissions ?? []).filter((s) => !!s.fileUrl).map((s) => [s.studentId, s]),
    );
    // 10-sep-2026: esto miraba `rubricCriteria.length`, que es el DESGLOSE por
    // pregunta, no la pauta. Con corrección holística el grader solo necesita
    // `rubricFileUrl` (ver /api/evaluations/[id]/grade, que rechaza con "no
    // tiene una pauta de corrección subida"); los criterios son opcionales y
    // sirven para la tabla por pregunta. Si la extracción automática de la
    // pauta fallaba, la evaluación tenía pauta pero cero criterios y esta
    // pantalla saltaba la corrección diciendo "sin pauta configurada".
    const hasPauta = !!evaluation?.rubricFileUrl;

    const addFiles = useCallback((incoming: FileList | File[]) => {
        const accepted = Array.from(incoming).filter((f) => {
            const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
            return ["jpg", "jpeg", "png", "webp", "pdf"].includes(ext);
        });
        setFiles((prev) => {
            const existingIds = new Set(prev.map((e) => `${e.file.name}-${e.file.size}`));
            const fresh = accepted
                .filter((f) => !existingIds.has(`${f.name}-${f.size}`))
                .map((f) => makeEntry(f, students));
            return [...prev, ...fresh];
        });
    }, [students]);

    function handleDrop(e: React.DragEvent) {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files.length > 0) addFiles(e.dataTransfer.files);
    }

    function removeFile(id: string) {
        setFiles((prev) => {
            const entry = prev.find((f) => f.id === id);
            if (entry?.previewUrl) URL.revokeObjectURL(entry.previewUrl);
            return prev.filter((f) => f.id !== id);
        });
    }

    function updateStudent(id: string, text: string) {
        const typed = resolveTypedStudent(text, students);
        const matchLevel: MatchLevel = typed.kind === "enrolled" ? "manual" : typed.kind === "new" ? "new" : "none";
        setFiles((prev) => prev.map((f) => f.id === id
            ? { ...f, studentText: text, studentId: typed.kind === "enrolled" ? typed.studentId : null, matchLevel }
            : f));
    }

    // 26-nov-2026: exámenes anónimos (Gestión Financiera, por folio): el alumno
    // es el nombre del archivo. "Folio_01.pdf" → "Folio 01". Solo completa las
    // filas pendientes que siguen vacías; las demás no se tocan.
    function fillFromFileNames() {
        setFiles((prev) => prev.map((f) => {
            if (f.status !== "pending" || f.studentText.trim()) return f;
            const text = f.file.name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
            const typed = resolveTypedStudent(text, students);
            const matchLevel: MatchLevel = typed.kind === "enrolled" ? "manual" : typed.kind === "new" ? "new" : "none";
            return { ...f, studentText: text, studentId: typed.kind === "enrolled" ? typed.studentId : null, matchLevel };
        }));
    }

    // 10-sep-2026: `res.json()` revienta si el servidor responde algo que no es
    // JSON (una página de error 500, un 413 por archivo grande). Como esa
    // excepción salía de uploadOne y de handleUploadAll sin que nadie la
    // atrapara, la fila se quedaba con el spinner girando para siempre y el
    // botón bloqueado en "Subiendo...".
    const readJson = useCallback(async <T,>(res: Response, contexto: string): Promise<T> => {
        const text = await res.text();
        try {
            return JSON.parse(text) as T;
        } catch {
            const detalle = text.trim().slice(0, 140) || "(respuesta vacía)";
            throw new Error(`${contexto}: el servidor respondió ${res.status} y no fue JSON — ${detalle}`);
        }
    }, []);

    const uploadOne = useCallback(async (
        entry: FileEntry,
        setPhase: (mensaje: string) => void,
        replaceExisting: boolean,
    ): Promise<FileEntry> => {
        const who = entryStudent(entry, students);
        if ("problem" in who) {
            return { ...entry, status: "error", message: who.problem };
        }

        // 1. Subir el archivo (directo a S3 si se puede, ver src/lib/uploadClient.ts).
        setPhase("Subiendo archivo...");
        const uploadRes = await uploadSubmissionFile(entry.file, evaluationId);
        const uploadData = await readJson<{ success: boolean; url?: string; error?: string }>(uploadRes, "Al subir el archivo");
        if (!uploadData.success) {
            return { ...entry, status: "error", message: uploadData.error ?? "Error al subir archivo" };
        }

        // 2. Registrar la entrega con el archivo subido. 28-ago-2026: ya no
        // se corre OCR acá — la IA va a leer la foto directamente más abajo.
        setPhase("Registrando entrega...");
        const res = await fetch("/api/records/batch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                assessmentId: evaluationId,
                records: [{
                    // 04-nov-2026: un alumno que no está matriculado va por
                    // nombre y el servidor lo crea y lo matricula en el curso.
                    ...("studentId" in who
                        ? { studentId: who.studentId }
                        : { studentName: who.newName, createIfMissing: true }),
                    fileName: uploadData.url,
                    replaceExisting,
                }],
            }),
        });
        const data = await readJson<{
            success: boolean;
            error?: string;
            errors?: Array<{ record: string; error: string }>;
            results?: Array<{ studentId: string; submissionId: string; createdStudent?: boolean }>;
        }>(res, "Al registrar la entrega");
        if (!data.success) {
            return { ...entry, status: "error", message: data.error ?? data.errors?.[0]?.error ?? "Error" };
        }

        // 10-sep-2026: si el batch no devolvió submissionId la entrega NO quedó
        // registrada — antes esto se marcaba como éxito ("Ingresado — no se
        // pudo calificar"), escondiendo que no se había guardado nada.
        const result = data.results?.[0];
        if (!result?.submissionId) {
            return { ...entry, status: "error", message: data.errors?.[0]?.error ?? "No se pudo registrar la entrega" };
        }
        const submissionId = result.submissionId;
        const registered: FileEntry = { ...entry, studentId: result.studentId, createdStudent: !!result.createdStudent };

        if (!isGradable(entry.file)) {
            return { ...registered, status: "success", message: "Subido — formato no soportado para calificación directa (solo imágenes y PDF)" };
        }

        // 3. Corrección automática: si hay pauta configurada, la entrega queda
        // en la cola de corrección del servidor (27-nov-2026, ver
        // src/lib/gradingJobs.ts), que la corrige aunque se cierre la página.
        // El resultado queda en estado AI_GRADED — el profesor lo sigue
        // revisando antes de publicarlo, no se salta el HITL.
        if (!hasPauta) {
            return { ...registered, status: "success", message: "Ingresado — sin pauta subida, no se calificó" };
        }
        return { ...registered, status: "success", message: "Ingresado — en cola para corregir con IA", queuedSubmissionId: submissionId };
    }, [evaluationId, hasPauta, readJson, students]);

    // 27-nov-2026: las entregas subidas se corrigen en el servidor, todas en un
    // mismo trabajo; el progreso se ve en la evaluación.
    async function enqueueGrading(submissionIds: string[]) {
        const markQueued = (message: string) => setFiles((prev) => prev.map((f) =>
            f.queuedSubmissionId && submissionIds.includes(f.queuedSubmissionId) ? { ...f, message } : f));
        try {
            const res = await fetch(`/api/evaluations/${evaluationId}/grading-jobs`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ submissionIds }),
            });
            const data = await readJson<{ success: boolean; error?: string }>(res, "Al encolar la corrección");
            if (data.success) {
                setQueuedCount((n) => n + submissionIds.length);
                markQueued("Ingresado — corrigiéndose con IA en el servidor");
            } else {
                markQueued(`Ingresado — no se pudo calificar: ${data.error ?? "error desconocido"}`);
            }
        } catch (e) {
            markQueued(`Ingresado — no se pudo calificar: ${e instanceof Error ? e.message : "error de red"}`);
        }
    }

    async function handleUploadAll() {
        const pending = files.filter((f) => f.status === "pending");
        if (pending.length === 0) return;

        // 27-sep-2026: dos archivos para el mismo alumno se pisarían entre sí
        // (una sola entrega por alumno y evaluación).
        const nameOf = (f: FileEntry) => {
            const who = entryStudent(f, students);
            if ("studentId" in who) return students.find((s) => s.id === who.studentId)?.name ?? "alumno";
            return "newName" in who ? who.newName : f.studentText;
        };
        const studentIdOf = (f: FileEntry) => {
            const who = entryStudent(f, students);
            return "studentId" in who ? who.studentId : null;
        };
        const byKey = new Map<string, FileEntry[]>();
        for (const f of pending) {
            const key = entryStudentKey(f, students);
            if (key) byKey.set(key, [...(byKey.get(key) ?? []), f]);
        }
        const duplicated = [...byKey.values()].filter((fs) => fs.length > 1).map((fs) => nameOf(fs[0]));
        if (duplicated.length > 0) {
            alert(`Hay alumnos con más de un archivo asignado:\n\n${duplicated.map((n) => `• ${n}`).join("\n")}\n\nDeja un solo archivo por alumno (quita los demás o asígnalos a otro alumno).`);
            return;
        }

        // 04-nov-2026: los alumnos escritos que no están matriculados se
        // agregan al curso; se confirma la lista para no crear uno mal escrito.
        const newNames = pending.flatMap((f) => {
            const who = entryStudent(f, students);
            return "newName" in who ? [who.newName] : [];
        });
        if (newNames.length > 0) {
            const ok = confirm(
                `${newNames.length} alumno(s) no están matriculados en ${evaluation?.course.name ?? "el curso"} y se van a agregar:\n\n` +
                `${newNames.map((n) => `• ${n}`).join("\n")}\n\nRevisa que los nombres estén bien escritos. ¿Continuar?`,
            );
            if (!ok) return;
        }

        // Alumnos que ya tienen entrega: se reemplaza solo con confirmación
        // explícita. La corrección anterior vuelve a "pendiente" y la nota
        // auditada queda guardada en el historial (ver gradingReset.ts).
        const replacements = pending.filter((f) => {
            const id = studentIdOf(f);
            return !!id && existingByStudent.has(id);
        });
        if (replacements.length > 0) {
            const lines = replacements
                .map((f) => `• ${nameOf(f)}: ${describeExisting(existingByStudent.get(studentIdOf(f) ?? ""))}`)
                .join("\n");
            const ok = confirm(
                `${replacements.length} alumno(s) ya tienen una entrega en esta evaluación:\n\n${lines}\n\n` +
                `Si continúas, se reemplaza su archivo y la corrección anterior vuelve a "pendiente" ` +
                `(la nota revisada queda guardada en el historial de versiones). ¿Continuar?`,
            );
            if (!ok) return;
        }
        const replaceIds = new Set(replacements.map((f) => f.id));

        setUploading(true);
        const queued: string[] = [];
        try {
            for (const entry of pending) {
                setFiles((prev) => prev.map((f) => f.id === entry.id ? { ...f, status: "uploading", message: "Subiendo archivo..." } : f));

                const setPhase = (mensaje: string) => {
                    setFiles((prev) => prev.map((f) => f.id === entry.id ? { ...f, message: mensaje } : f));
                };

                // Cada archivo se aísla: si uno explota, los demás siguen y la
                // fila queda en error en vez de girando indefinidamente.
                let result: FileEntry;
                try {
                    result = await uploadOne(entry, setPhase, replaceIds.has(entry.id));
                } catch (e) {
                    console.error("[ingresar] fallo al procesar", entry.file.name, e);
                    result = {
                        ...entry,
                        status: "error",
                        message: e instanceof Error ? e.message : "Error inesperado al procesar el archivo",
                    };
                }
                if (result.queuedSubmissionId) queued.push(result.queuedSubmissionId);
                setFiles((prev) => prev.map((f) => f.id === entry.id ? result : f));
            }
            if (queued.length > 0) await enqueueGrading(queued);
        } finally {
            setUploading(false);
            // Refresca las entregas existentes para que los avisos de
            // "ya tiene una entrega" reflejen lo recién subido.
            void loadEvaluation();
        }
    }

    if (loading) return <div className="d-flex justify-content-center py-5"><div className="spinner-border text-primary" role="status" /></div>;

    const pending = files.filter((f) => f.status === "pending");
    const succeeded = files.filter((f) => f.status === "success");
    const unmatched = pending.filter((f) => "problem" in entryStudent(f, students));
    const newStudentCount = pending.filter((f) => "newName" in entryStudent(f, students)).length;
    const allDone = files.length > 0 && succeeded.length === files.length;
    // Sugerencias del campo Alumno. Con nombres repetidos se sugiere el correo,
    // que es lo que distingue a uno de otro.
    const repeatedNames = new Set(
        students
            .map((s) => normalizeStudentName(s.name))
            .filter((key, i, all) => all.indexOf(key) !== i),
    );

    return (
        <div className="container-fluid px-0">
            <Link href={`/evaluaciones/${evaluationId}`} className="btn btn-link text-decoration-none ps-0 mb-2 d-inline-flex align-items-center gap-2">
                <ArrowLeft size={16} /> {evaluation?.title ?? "Evaluación"}
            </Link>

            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start gap-3 mb-4">
                <div>
                    <h1 className="h2 fw-bold mb-1">Ingresar Exámenes</h1>
                    <p className="text-secondary mb-0">
                        {evaluation?.course.name} — {evaluation?.title}
                        {students.length > 0 && <span className="ms-2 badge text-bg-secondary">{students.length} alumnos inscritos</span>}
                    </p>
                </div>
                {files.length > 0 && pending.length > 0 && (
                    <div className="text-md-end">
                        <button
                            type="button"
                            className="btn btn-primary d-flex align-items-center gap-2"
                            disabled={uploading || unmatched.length > 0}
                            onClick={() => void handleUploadAll()}
                        >
                            {uploading
                                ? <><span className="spinner-border spinner-border-sm" role="status" /> Subiendo...</>
                                : <><Upload size={15} /> Ingresar {pending.length} examen{pending.length !== 1 ? "es" : ""}</>
                            }
                        </button>
                        {/* 10-sep-2026: antes el botón quedaba habilitado y cada archivo sin
                        alumno fallaba en silencio dentro de su fila — se veía como que el
                        clic no hacía nada. Ahora el motivo está junto al botón. */}
                        {unmatched.length > 0 && !uploading && (
                            <div className="text-danger small mt-2 d-flex align-items-center gap-1 justify-content-md-end">
                                <AlertCircle size={13} />
                                Escribe el alumno de {unmatched.length} archivo{unmatched.length !== 1 ? "s" : ""} para poder ingresar
                            </div>
                        )}
                    </div>
                )}
            </div>

            {!loading && evaluation && !hasPauta && (
                <div className="alert alert-warning d-flex align-items-center gap-2 mb-4" role="alert">
                    <AlertCircle size={16} />
                    <span>
                        Esta evaluación no tiene pauta subida — los exámenes se van a subir,
                        pero no se van a calificar automáticamente. Súbela en la pestaña &quot;Rúbrica&quot; de la evaluación.
                    </span>
                </div>
            )}

            {/* Drop zone */}
            <Card className="border-0 mb-4">
                <div
                    onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={handleDrop}
                    className={`import-drop-zone rounded-3 border d-flex flex-column align-items-center justify-content-center py-5 px-3 text-center ${dragging ? "border-primary bg-primary-subtle" : ""}`}
                    role="presentation"
                >
                    <Upload size={36} className={`mb-3 ${dragging ? "text-primary" : "text-secondary"}`} />
                    <p className="fw-medium mb-1">{dragging ? "Suelta aquí" : "Arrastra imágenes o una carpeta aquí"}</p>
                    <p className="text-secondary small mb-3">
                        JPG · PNG · PDF — el alumno se sugiere por el nombre del archivo; si no está en el curso, escríbelo y se agrega
                    </p>
                    <div className="d-flex gap-2">
                        <button type="button" className="btn btn-outline-primary btn-sm d-flex align-items-center gap-2" onClick={() => inputFilesRef.current?.click()}>
                            <FileText size={14} /> Seleccionar archivos
                        </button>
                        <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-2" onClick={() => inputFolderRef.current?.click()}>
                            <FolderOpen size={14} /> Seleccionar carpeta
                        </button>
                    </div>
                </div>

                <input
                    ref={inputFilesRef}
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx"
                    className="d-none"
                    aria-label="Seleccionar archivos de exámenes"
                    onChange={(e) => { if (e.target.files) { addFiles(e.target.files); e.target.value = ""; } }}
                />
                <input
                    ref={inputFolderRef}
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx"
                    className="d-none"
                    aria-label="Seleccionar carpeta de exámenes"
                    onChange={(e) => { if (e.target.files) { addFiles(e.target.files); e.target.value = ""; } }}
                />
            </Card>

            {/* Summary bar */}
            {files.length > 0 && !allDone && (
                <div className="d-flex align-items-center gap-3 mb-3 small">
                    <span className="text-secondary">{files.length} archivo{files.length !== 1 ? "s" : ""}</span>
                    <span className="text-success fw-semibold">
                        <CheckCircle size={13} className="me-1" />
                        {pending.length - unmatched.length} identificados
                    </span>
                    {newStudentCount > 0 && (
                        <span className="text-info-emphasis fw-semibold">
                            <UserPlus size={13} className="me-1" />
                            {newStudentCount} nuevo{newStudentCount !== 1 ? "s" : ""} en el curso
                        </span>
                    )}
                    {unmatched.length > 0 && (
                        <span className="text-danger fw-semibold">
                            <AlertCircle size={13} className="me-1" />
                            {unmatched.length} sin asignar
                        </span>
                    )}
                    {unmatched.length > 0 && (
                        <button
                            type="button"
                            className="btn btn-link btn-sm p-0"
                            onClick={fillFromFileNames}
                            title={"Para exámenes anónimos (p. ej. \"Folio_01.pdf\" → alumno \"Folio 01\"). Solo completa los que están vacíos."}
                        >
                            Usar el nombre del archivo como alumno
                        </button>
                    )}
                    {succeeded.length > 0 && (
                        <span className="text-secondary">{succeeded.length} ingresados</span>
                    )}
                </div>
            )}

            {/* File table */}
            {files.length > 0 && (
                <Card className="border-0">
                    {allDone ? (
                        <div className="text-center py-4">
                            <CheckCircle size={48} className="text-success mb-3" />
                            <h3 className="h5 fw-semibold mb-1">¡Listo!</h3>
                            <p className="text-secondary mb-1">{succeeded.length} examen{succeeded.length !== 1 ? "es" : ""} ingresado{succeeded.length !== 1 ? "s" : ""} correctamente.</p>
                            {succeeded.some((f) => f.createdStudent) && (
                                <p className="text-secondary small mb-1">
                                    {succeeded.filter((f) => f.createdStudent).length} alumno{succeeded.filter((f) => f.createdStudent).length !== 1 ? "s" : ""} nuevo{succeeded.filter((f) => f.createdStudent).length !== 1 ? "s" : ""} agregado{succeeded.filter((f) => f.createdStudent).length !== 1 ? "s" : ""} al curso, sin correo.
                                </p>
                            )}
                            {queuedCount > 0 && (
                                <p className="text-success small mb-1">
                                    {queuedCount} se están corrigiendo con IA en el servidor. Puedes cerrar esta página: el progreso se ve en la evaluación. Revísalos antes de publicar.
                                </p>
                            )}
                            {succeeded.some((f) => f.message.startsWith("Subido")) && (
                                <p className="text-warning small mb-3">
                                    {succeeded.filter((f) => f.message.startsWith("Subido")).length} en formato no soportado (Word, etc.) — se subieron pero no se pueden calificar automáticamente por ahora.
                                </p>
                            )}
                            {succeeded.some((f) => f.message.startsWith("Ingresado — no se pudo calificar") || f.message.startsWith("Ingresado — sin pauta")) && (
                                <p className="text-warning small mb-3">
                                    {succeeded.filter((f) => f.message.startsWith("Ingresado — no se pudo calificar") || f.message.startsWith("Ingresado — sin pauta")).length} se subieron pero no se pudieron calificar automáticamente.
                                </p>
                            )}
                            <Link href={`/evaluaciones/${evaluationId}`} className="btn btn-success d-inline-flex align-items-center gap-2">
                                <CheckCircle size={16} /> Ver evaluación
                            </Link>
                        </div>
                    ) : (
                        <div className="table-responsive">
                            <datalist id="ingresar-alumnos">
                                {students.map((s) => repeatedNames.has(normalizeStudentName(s.name))
                                    ? <option key={s.id} value={s.email}>{s.name}</option>
                                    : <option key={s.id} value={s.name}>{displayStudentEmail(s.email)}</option>)}
                            </datalist>
                            <table className="table align-middle mb-0">
                                <thead>
                                    <tr>
                                        <th className="ingresar-th-thumb"><span className="visually-hidden">Vista previa</span></th>
                                        <th>Archivo</th>
                                        <th>Alumno</th>
                                        <th className="text-center">Match</th>
                                        <th className="text-center">Estado</th>
                                        <th><span className="visually-hidden">Quitar</span></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {files.map((entry) => (
                                        <tr key={entry.id}>
                                            {/* Thumbnail */}
                                            <td className="p-1">
                                                {entry.previewUrl ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                        src={entry.previewUrl}
                                                        alt=""
                                                        className="rounded ingresar-thumb-img"
                                                    />
                                                ) : (
                                                    <div className="d-flex align-items-center justify-content-center rounded bg-secondary-subtle ingresar-thumb-placeholder">
                                                        <ImageIcon size={18} className="text-secondary" />
                                                    </div>
                                                )}
                                            </td>

                                            {/* Filename */}
                                            <td>
                                                <span className="small text-truncate d-block ingresar-filename">
                                                    {entry.file.name}
                                                </span>
                                                <span className="text-secondary ingresar-filesize">
                                                    {(entry.file.size / 1024).toFixed(0)} KB
                                                </span>
                                            </td>

                                            {/* Student: texto libre con sugerencias de los matriculados (04-nov-2026) */}
                                            <td className="ingresar-student-col">
                                                {entry.status === "pending" && (() => {
                                                    const who = entryStudent(entry, students);
                                                    const key = entryStudentKey(entry, students);
                                                    const existing = "studentId" in who ? describeExisting(existingByStudent.get(who.studentId)) : null;
                                                    const repeated = !!key && pending.filter((f) => entryStudentKey(f, students) === key).length > 1;
                                                    const showProblem = "problem" in who && entry.studentText.trim() !== "";
                                                    return (
                                                        <>
                                                            <input
                                                                type="text"
                                                                className={`form-control form-control-sm ${showProblem ? "is-invalid" : ""}`}
                                                                list="ingresar-alumnos"
                                                                value={entry.studentText}
                                                                placeholder="Nombre del alumno"
                                                                autoComplete="off"
                                                                onChange={(e) => updateStudent(entry.id, e.target.value)}
                                                                aria-label={`Alumno para ${entry.file.name}`}
                                                            />
                                                            {showProblem && "problem" in who && (
                                                                <div className="small text-danger mt-1">{who.problem}</div>
                                                            )}
                                                            {"newName" in who && !repeated && (
                                                                <div className="small text-info-emphasis mt-1 d-flex align-items-start gap-1">
                                                                    <UserPlus size={13} className="flex-shrink-0 mt-1" />
                                                                    <span>No está en el curso: se agrega al ingresar.</span>
                                                                </div>
                                                            )}
                                                            {(repeated || existing) && (
                                                                <div className="small text-warning-emphasis mt-1 d-flex align-items-start gap-1">
                                                                    <AlertCircle size={13} className="flex-shrink-0 mt-1" />
                                                                    <span>
                                                                        {repeated ? "Este alumno tiene otro archivo en la lista." : `${existing} — se reemplazará.`}
                                                                    </span>
                                                                </div>
                                                            )}
                                                        </>
                                                    );
                                                })()}
                                                {entry.status !== "pending" && (
                                                    <span className="small">
                                                        {students.find((s) => s.id === entry.studentId)?.name ?? (entry.studentText.trim() || "—")}
                                                        {entry.createdStudent && <span className="text-secondary"> · agregado al curso</span>}
                                                    </span>
                                                )}
                                            </td>

                                            {/* Match badge */}
                                            <td className="text-center">
                                                <span className={`app-soft-badge ${MATCH_BADGE[entry.matchLevel].cls}`}>
                                                    {MATCH_BADGE[entry.matchLevel].label}
                                                </span>
                                            </td>

                                            {/* Status */}
                                            <td className="text-center">
                                                {entry.status === "pending" && (
                                                    "problem" in entryStudent(entry, students)
                                                        ? <span className="badge text-bg-danger">Sin alumno</span>
                                                        : <span className="badge text-bg-secondary">Pendiente</span>
                                                )}
                                                {entry.status === "uploading" && (
                                                    <span className="d-flex align-items-center gap-2 small justify-content-center text-primary">
                                                        <span className="spinner-border spinner-border-sm" role="status" />
                                                        {entry.message || "Procesando..."}
                                                    </span>
                                                )}
                                                {entry.status === "success" && (
                                                    <span className="d-flex align-items-center gap-1 small justify-content-center text-success">
                                                        <CheckCircle size={14} />
                                                        {entry.message || "Ingresado"}
                                                    </span>
                                                )}
                                                {entry.status === "error" && (
                                                    <span className="d-flex align-items-center gap-1 text-danger small justify-content-center">
                                                        <AlertCircle size={14} /> {entry.message}
                                                    </span>
                                                )}
                                            </td>

                                            {/* Remove */}
                                            <td>
                                                {entry.status === "pending" && (
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm btn-outline-danger"
                                                        onClick={() => removeFile(entry.id)}
                                                        aria-label={`Quitar ${entry.file.name}`}
                                                    >
                                                        <X size={13} />
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>
            )}
        </div>
    );
}
