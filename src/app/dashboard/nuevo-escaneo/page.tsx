"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { Camera, FileUp, Upload, Trash2, ScanLine, Save, Plus, Pencil, X, Check } from "lucide-react";
import { Card, Button } from "@/components/common";

type ScanMethod = "camera" | "file" | "";

type Course = {
    id: string;
    name: string;
};

type Evaluation = {
    id: string;
    courseId: string;
    title: string;
};

type Student = {
    id: string;
    name: string;
    email: string;
};

type UploadStatus = "pending" | "processing" | "done" | "error";

type UploadItem = {
    id: string;
    file: File;
    previewUrl: string;
    status: UploadStatus;
    uploadedUrl: string | null;
    // 10-sep-2026: el alumno ahora se elige explícitamente (antes se adivinaba
    // desde el nombre del archivo, ver nota en saveResults).
    studentId: string | null;
    errorMessage?: string;
};

type ApiResult<T = unknown> = {
    success: boolean;
    error?: string;
} & T;

async function parseJsonSafe<T>(response: Response): Promise<ApiResult<T>> {
    const rawText = await response.text();

    if (!rawText) {
        return {
            success: false,
            error: `Respuesta vacía del servidor (${response.status})`,
        } as ApiResult<T>;
    }

    try {
        return JSON.parse(rawText) as ApiResult<T>;
    } catch {
        return {
            success: false,
            error: `Respuesta inválida del servidor (${response.status})`,
        } as ApiResult<T>;
    }
}

export default function NuevoEscaneoPage() {
    const [method, setMethod] = useState<ScanMethod>("");
    const [courses, setCourses] = useState<Course[]>([]);
    const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
    const [selectedCourseId, setSelectedCourseId] = useState("");
    const [selectedEvaluationId, setSelectedEvaluationId] = useState("");
    const [uploadItems, setUploadItems] = useState<UploadItem[]>([]);
    const [isScanning, setIsScanning] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [newCourseName, setNewCourseName] = useState("");
    const [newEvaluationName, setNewEvaluationName] = useState("");
    const [editingCourseId, setEditingCourseId] = useState("");
    const [editingCourseName, setEditingCourseName] = useState("");
    const [editingEvaluationId, setEditingEvaluationId] = useState("");
    const [editingEvaluationName, setEditingEvaluationName] = useState("");

    const loadCourses = async (preferredCourseId?: string) => {
        const response = await fetch("/api/courses");
        const result = await parseJsonSafe<{ courses: Course[] }>(response);
        if (!result.success) return;

        const nextCourses: Course[] = result.courses;
        setCourses(nextCourses);

        if (nextCourses.length === 0) {
            setSelectedCourseId("");
            return;
        }

        const exists = preferredCourseId && nextCourses.some((course) => course.id === preferredCourseId);
        setSelectedCourseId(exists ? preferredCourseId : nextCourses[0].id);
    };

    const loadEvaluations = async (courseId: string, preferredEvaluationId?: string) => {
        if (!courseId) {
            setEvaluations([]);
            setSelectedEvaluationId("");
            return;
        }

        const response = await fetch(`/api/evaluations?courseId=${courseId}`);
        const result = await parseJsonSafe<{ evaluations: Evaluation[] }>(response);
        if (!result.success) return;

        const nextEvaluations: Evaluation[] = result.evaluations;
        setEvaluations(nextEvaluations);

        if (nextEvaluations.length === 0) {
            setSelectedEvaluationId("");
            return;
        }

        const exists = preferredEvaluationId && nextEvaluations.some((e) => e.id === preferredEvaluationId);
        setSelectedEvaluationId(exists ? preferredEvaluationId : nextEvaluations[0].id);
    };

    useEffect(() => {
        void (async () => { await loadCourses(); })();
    }, []);

    useEffect(() => {
        void (async () => { await loadEvaluations(selectedCourseId); })();
    }, [selectedCourseId]);

    // 28-ago-2026: sin OCR, para saber si conviene calificar automático al
    // guardar necesitamos saber si la evaluación ya tiene pauta configurada.
    const [hasRubric, setHasRubric] = useState(false);
    const [students, setStudents] = useState<Student[]>([]);
    useEffect(() => {
        if (!selectedEvaluationId) { setHasRubric(false); setStudents([]); return; }
        fetch(`/api/evaluations/${selectedEvaluationId}`)
            .then((r) => r.json())
            .then((d: {
                success: boolean;
                evaluation?: {
                    rubricFileUrl?: string | null;
                    course?: { enrollments?: Array<{ student: Student }> };
                };
            }) => {
                // 10-sep-2026: se mira `rubricFileUrl` (la pauta), no
                // `rubricCriteria` (el desglose por pregunta, opcional) — es lo
                // único que exige /api/evaluations/[id]/grade.
                setHasRubric(!!d.success && !!d.evaluation?.rubricFileUrl);
                setStudents((d.evaluation?.course?.enrollments ?? []).map((e) => e.student));
            })
            .catch(() => { setHasRubric(false); setStudents([]); });
    }, [selectedEvaluationId]);

    // Al cambiar de evaluación cambia la lista de alumnos matriculados, así que
    // las asignaciones previas dejan de ser válidas.
    useEffect(() => {
        setUploadItems((previous) => previous.map((item) => ({ ...item, studentId: null })));
    }, [selectedEvaluationId]);

    const uploadItemsRef = useRef<UploadItem[]>([]);
    uploadItemsRef.current = uploadItems;
    useEffect(() => {
        return () => {
            uploadItemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
        };
    }, []);

    const processedCount = useMemo(
        () => uploadItems.filter((item) => item.status === "done").length,
        [uploadItems],
    );

    const createCourse = async () => {
        const name = newCourseName.trim();
        if (!name) { alert("Ingresa un nombre de curso."); return; }

        const response = await fetch("/api/courses", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
        });
        const result = await parseJsonSafe<{ course: Course }>(response);

        if (!result.success) { alert(result.error ?? "No se pudo crear el curso."); return; }

        setNewCourseName("");
        await loadCourses(result.course.id);
    };

    const startEditCourse = (course: Course) => {
        setEditingCourseId(course.id);
        setEditingCourseName(course.name);
    };

    const saveCourse = async () => {
        const name = editingCourseName.trim();
        if (!editingCourseId || !name) { alert("Nombre de curso inválido."); return; }

        const response = await fetch(`/api/courses/${editingCourseId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
        });
        const result = await parseJsonSafe<{ course: Course }>(response);

        if (!result.success) { alert(result.error ?? "No se pudo actualizar el curso."); return; }

        setEditingCourseId("");
        setEditingCourseName("");
        await loadCourses(selectedCourseId);
    };

    const deleteCourse = async (course: Course) => {
        const confirmed = window.confirm(`Eliminar el curso "${course.name}" y todas sus evaluaciones?`);
        if (!confirmed) return;

        const response = await fetch(`/api/courses/${course.id}`, { method: "DELETE" });
        const result = await parseJsonSafe(response);
        if (!result.success) { alert(result.error ?? "No se pudo eliminar el curso."); return; }

        if (editingCourseId === course.id) { setEditingCourseId(""); setEditingCourseName(""); }
        await loadCourses();
    };

    const createEvaluation = async () => {
        const title = newEvaluationName.trim();
        if (!selectedCourseId) { alert("Selecciona un curso primero."); return; }
        if (!title) { alert("Ingresa un nombre de evaluación."); return; }

        const response = await fetch("/api/evaluations", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ courseId: selectedCourseId, title }),
        });
        const result = await parseJsonSafe<{ evaluation: Evaluation }>(response);

        if (!result.success) { alert(result.error ?? "No se pudo crear la evaluación."); return; }

        setNewEvaluationName("");
        await loadEvaluations(selectedCourseId, result.evaluation.id);
    };

    const startEditEvaluation = (evaluation: Evaluation) => {
        setEditingEvaluationId(evaluation.id);
        setEditingEvaluationName(evaluation.title);
    };

    const saveEvaluation = async () => {
        const title = editingEvaluationName.trim();
        if (!editingEvaluationId || !title) { alert("Nombre de evaluación inválido."); return; }

        const response = await fetch(`/api/evaluations/${editingEvaluationId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title }),
        });
        const result = await parseJsonSafe<{ evaluation: Evaluation }>(response);

        if (!result.success) { alert(result.error ?? "No se pudo actualizar la evaluación."); return; }

        setEditingEvaluationId("");
        setEditingEvaluationName("");
        await loadEvaluations(selectedCourseId, selectedEvaluationId);
    };

    const deleteEvaluation = async (evaluation: Evaluation) => {
        const confirmed = window.confirm(`Eliminar la evaluación "${evaluation.title}"?`);
        if (!confirmed) return;

        const response = await fetch(`/api/evaluations/${evaluation.id}`, { method: "DELETE" });
        const result = await parseJsonSafe(response);
        if (!result.success) { alert(result.error ?? "No se pudo eliminar la evaluación."); return; }

        if (editingEvaluationId === evaluation.id) { setEditingEvaluationId(""); setEditingEvaluationName(""); }
        await loadEvaluations(selectedCourseId);
    };

    const onSelectFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files ?? []);
        if (files.length === 0) return;

        const imageFiles = files.filter((file) => file.type.startsWith("image/"));
        if (imageFiles.length === 0) { alert("Selecciona al menos una imagen válida (JPG, PNG, WEBP)"); return; }

        const nextItems: UploadItem[] = imageFiles.map((file) => ({
            id: `${file.name}-${file.lastModified}-${file.size}`,
            file,
            previewUrl: URL.createObjectURL(file),
            status: "pending",
            uploadedUrl: null,
            studentId: null,
        }));

        setUploadItems((previous) => [...previous, ...nextItems]);
        setMethod("file");
        event.target.value = "";
    };

    const assignStudent = (id: string, studentId: string) => {
        setUploadItems((previous) =>
            previous.map((item) => item.id === id ? { ...item, studentId: studentId || null } : item),
        );
    };

    const removeItem = (id: string) => {
        setUploadItems((previous) => {
            const target = previous.find((item) => item.id === id);
            if (target) URL.revokeObjectURL(target.previewUrl);
            return previous.filter((item) => item.id !== id);
        });
    };

    // 28-ago-2026: se saca el OCR de acá también — se sube el archivo real al
    // servidor (antes esta pantalla ni siquiera guardaba el archivo, solo el
    // nombre y el texto OCR) para poder calificarlo con IA directo sobre la
    // imagen más adelante.
    const uploadFiles = async () => {
        if (uploadItems.length === 0) { alert("Primero sube fotos de pruebas."); return; }
        if (!selectedEvaluationId) { alert("Selecciona una evaluación antes de subir."); return; }

        setIsScanning(true);

        for (const currentItem of uploadItems) {
            setUploadItems((previous) =>
                previous.map((item) =>
                    item.id === currentItem.id ? { ...item, status: "processing", errorMessage: "" } : item,
                ),
            );

            try {
                const form = new FormData();
                form.append("file", currentItem.file);
                form.append("evaluationId", selectedEvaluationId);
                const response = await fetch("/api/upload", { method: "POST", body: form });
                const result = await parseJsonSafe<{ url?: string }>(response);

                if (!result.success || !result.url) throw new Error(result.error ?? "No se pudo subir el archivo");

                setUploadItems((previous) =>
                    previous.map((item) =>
                        item.id === currentItem.id ? { ...item, status: "done", uploadedUrl: result.url ?? null } : item,
                    ),
                );
            } catch (error) {
                setUploadItems((previous) =>
                    previous.map((item) =>
                        item.id === currentItem.id
                            ? { ...item, status: "error", uploadedUrl: null, errorMessage: error instanceof Error ? error.message : "Error al subir" }
                            : item,
                    ),
                );
            }
        }

        setIsScanning(false);
    };

    const saveResults = async () => {
        if (!selectedEvaluationId) { alert("Selecciona una evaluación antes de guardar."); return; }

        // 10-sep-2026: antes el alumno se adivinaba con parseStudentFromFileName
        // desde el nombre del archivo y el backend creaba al alumno si no
        // existía — un archivo "CamScanner 09-10-2026.pdf" terminaba guardado
        // bajo un alumno fantasma y la pantalla decía "guardado correctamente".
        // Ahora el alumno se elige a mano, igual que en "Ingresar Exámenes".
        const uploaded = uploadItems.filter((item) => item.status === "done" && item.uploadedUrl);
        if (uploaded.length === 0) { alert("No hay archivos subidos para guardar."); return; }

        const sinAlumno = uploaded.filter((item) => !item.studentId);
        if (sinAlumno.length > 0) {
            alert(
                `Asigna un alumno a ${sinAlumno.length} archivo${sinAlumno.length !== 1 ? "s" : ""} antes de guardar:\n` +
                sinAlumno.map((item) => `• ${item.file.name}`).join("\n"),
            );
            return;
        }

        // 27-sep-2026: dos archivos para el mismo alumno se pisarían entre sí
        // (una sola entrega por alumno y evaluación).
        const porAlumno = new Map<string, number>();
        for (const item of uploaded) porAlumno.set(item.studentId as string, (porAlumno.get(item.studentId as string) ?? 0) + 1);
        if ([...porAlumno.values()].some((n) => n > 1)) {
            alert("Hay alumnos con más de un archivo asignado. Deja un solo archivo por alumno antes de guardar.");
            return;
        }

        const records = uploaded.map((item) => ({
            studentId: item.studentId as string,
            fileName: item.uploadedUrl as string,
        }));

        setIsSaving(true);

        type BatchResult = {
            saved?: number;
            results?: Array<{ studentId: string; submissionId: string }>;
            errors?: Array<{ record: string; error: string; code?: string; studentId?: string }>;
        };
        const sendBatch = async (batch: Array<{ studentId: string; fileName: string; replaceExisting?: boolean }>) => {
            const response = await fetch("/api/records/batch", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ assessmentId: selectedEvaluationId, records: batch }),
            });
            return parseJsonSafe<BatchResult>(response);
        };

        try {
            let result = await sendBatch(records);

            // 27-sep-2026: alumnos que ya tenían una entrega en esta evaluación.
            // El backend no la reemplaza sin confirmación; se pregunta una vez
            // y se reenvían solo esos registros con replaceExisting.
            const conflicts = (result.errors ?? []).filter((e) => e.code === "EXISTING_SUBMISSION" && e.studentId);
            if (conflicts.length > 0) {
                const ok = confirm(
                    `${conflicts.length} alumno(s) ya tienen una entrega en esta evaluación:\n\n` +
                    conflicts.map((c) => `• ${students.find((st) => st.id === c.studentId)?.name ?? c.record}`).join("\n") +
                    `\n\nSi continúas, se reemplaza su archivo y la corrección anterior vuelve a "pendiente" ` +
                    `(la nota auditada queda guardada en el historial de versiones). ¿Reemplazar?`,
                );
                if (ok) {
                    const conflictIds = new Set(conflicts.map((c) => c.studentId));
                    const retry = await sendBatch(
                        records.filter((r) => conflictIds.has(r.studentId)).map((r) => ({ ...r, replaceExisting: true })),
                    );
                    result = {
                        ...retry,
                        success: (result.saved ?? 0) + (retry.saved ?? 0) > 0,
                        saved: (result.saved ?? 0) + (retry.saved ?? 0),
                        results: [...(result.results ?? []), ...(retry.results ?? [])],
                        errors: [
                            ...(result.errors ?? []).filter((e) => e.code !== "EXISTING_SUBMISSION"),
                            ...(retry.errors ?? []),
                        ],
                    };
                }
            }
            if (!result.success) throw new Error(result.error ?? "No se pudieron guardar los resultados");

            // Corrección automática, igual que en "Ingresar Exámenes": solo si
            // la evaluación ya tiene pauta configurada.
            let gradedCount = 0;
            if (hasRubric && result.results) {
                for (const r of result.results) {
                    try {
                        const gradeRes = await fetch(`/api/evaluations/${selectedEvaluationId}/grade`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ submissionId: r.submissionId }),
                        });
                        const gradeData = await gradeRes.json() as { success: boolean };
                        if (gradeData.success) gradedCount++;
                    } catch {
                        // sigue con el resto aunque una falle
                    }
                }
            }

            const summary = hasRubric
                ? `\n${gradedCount}/${result.saved} calificados automáticamente con IA.`
                : "\n(Esta evaluación no tiene pauta subida — no se calificaron automáticamente.)";
            const rechazados = (result.errors ?? []).length > 0
                ? `\n\nNo se guardaron ${result.errors!.length}:\n` +
                  result.errors!.map((e) => `• ${e.record}: ${e.error}`).join("\n")
                : "";
            alert(`Se guardaron ${result.saved} resultados correctamente.${summary}${rechazados}`);
        } catch (error) {
            alert(error instanceof Error ? error.message : "Error al guardar resultados");
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="container-fluid px-0">
            <div className="mb-4">
                <h1 className="h2 fw-bold mb-1">Nuevo Escaneo</h1>
                <p className="text-secondary mb-0">Sube fotos de pruebas y guárdalas por evaluación — si la evaluación tiene pauta configurada, se corrigen automáticamente con IA.</p>
            </div>

            <div className="row g-3">
                <div className="col-12 col-xl-7">
                    <Card className="border-0 mb-3">
                        <h2 className="h5 fw-semibold mb-3">Datos académicos</h2>
                        <div className="row g-3">
                            <div className="col-md-6">
                                <label className="form-label">Curso</label>
                                <select
                                    className="form-select"
                                    aria-label="Curso"
                                    title="Curso"
                                    value={selectedCourseId}
                                    onChange={(event) => setSelectedCourseId(event.target.value)}
                                >
                                    <option value="">Selecciona curso</option>
                                    {courses.map((course) => (
                                        <option key={course.id} value={course.id}>{course.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="col-md-6">
                                <label className="form-label">Evaluación</label>
                                <select
                                    className="form-select"
                                    aria-label="Evaluación"
                                    title="Evaluación"
                                    value={selectedEvaluationId}
                                    onChange={(event) => setSelectedEvaluationId(event.target.value)}
                                    disabled={!selectedCourseId}
                                >
                                    <option value="">Selecciona evaluación</option>
                                    {evaluations.map((evaluation) => (
                                        <option key={evaluation.id} value={evaluation.id}>{evaluation.title}</option>
                                    ))}
                                </select>
                            </div>

                            <div className="col-md-6">
                                <label className="form-label">Crear curso</label>
                                <div className="input-group">
                                    <input
                                        type="text"
                                        className="form-control"
                                        placeholder="Ej: Filosofía I"
                                        value={newCourseName}
                                        onChange={(event) => setNewCourseName(event.target.value)}
                                    />
                                    <button
                                        type="button"
                                        className="btn btn-outline-primary"
                                        onClick={() => void createCourse()}
                                        title="Crear curso"
                                        aria-label="Crear curso"
                                    >
                                        <Plus size={16} />
                                    </button>
                                </div>
                            </div>

                            <div className="col-md-6">
                                <label className="form-label">Crear evaluación</label>
                                <div className="input-group">
                                    <input
                                        type="text"
                                        className="form-control"
                                        placeholder="Ej: Parcial 1"
                                        value={newEvaluationName}
                                        onChange={(event) => setNewEvaluationName(event.target.value)}
                                        disabled={!selectedCourseId}
                                    />
                                    <button
                                        type="button"
                                        className="btn btn-outline-primary"
                                        onClick={() => void createEvaluation()}
                                        disabled={!selectedCourseId}
                                        title="Crear evaluación"
                                        aria-label="Crear evaluación"
                                    >
                                        <Plus size={16} />
                                    </button>
                                </div>
                            </div>
                        </div>

                        <div className="row g-3 mt-1">
                            <div className="col-md-6">
                                <h3 className="h6 mb-2">Gestión de cursos</h3>
                                <div className="table-responsive">
                                    <table className="table table-sm align-middle">
                                        <tbody>
                                            {courses.length === 0 && (
                                                <tr><td className="text-secondary">Sin cursos.</td></tr>
                                            )}
                                            {courses.map((course) => (
                                                <tr key={course.id}>
                                                    <td>
                                                        {editingCourseId === course.id ? (
                                                            <input
                                                                className="form-control form-control-sm"
                                                                value={editingCourseName}
                                                                onChange={(event) => setEditingCourseName(event.target.value)}
                                                                placeholder="Nombre del curso"
                                                                title="Nombre del curso"
                                                            />
                                                        ) : (
                                                            <span className={selectedCourseId === course.id ? "fw-semibold" : ""}>
                                                                {course.name}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="text-end">
                                                        {editingCourseId === course.id ? (
                                                            <div className="btn-group btn-group-sm">
                                                                <button type="button" className="btn btn-outline-success" onClick={() => void saveCourse()} title="Guardar" aria-label="Guardar curso"><Check size={14} /></button>
                                                                <button type="button" className="btn btn-outline-secondary" onClick={() => { setEditingCourseId(""); setEditingCourseName(""); }} title="Cancelar" aria-label="Cancelar"><X size={14} /></button>
                                                            </div>
                                                        ) : (
                                                            <div className="btn-group btn-group-sm">
                                                                <button type="button" className="btn btn-outline-primary" onClick={() => startEditCourse(course)} title="Editar curso" aria-label="Editar curso"><Pencil size={14} /></button>
                                                                <button type="button" className="btn btn-outline-danger" onClick={() => void deleteCourse(course)} title="Eliminar curso" aria-label="Eliminar curso"><Trash2 size={14} /></button>
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            <div className="col-md-6">
                                <h3 className="h6 mb-2">Gestión de evaluaciones</h3>
                                <div className="table-responsive">
                                    <table className="table table-sm align-middle">
                                        <tbody>
                                            {evaluations.length === 0 && (
                                                <tr><td className="text-secondary">Sin evaluaciones.</td></tr>
                                            )}
                                            {evaluations.map((evaluation) => (
                                                <tr key={evaluation.id}>
                                                    <td>
                                                        {editingEvaluationId === evaluation.id ? (
                                                            <input
                                                                className="form-control form-control-sm"
                                                                value={editingEvaluationName}
                                                                onChange={(event) => setEditingEvaluationName(event.target.value)}
                                                                placeholder="Nombre de la evaluación"
                                                                title="Nombre de la evaluación"
                                                            />
                                                        ) : (
                                                            <span className={selectedEvaluationId === evaluation.id ? "fw-semibold" : ""}>
                                                                {evaluation.title}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="text-end">
                                                        {editingEvaluationId === evaluation.id ? (
                                                            <div className="btn-group btn-group-sm">
                                                                <button type="button" className="btn btn-outline-success" onClick={() => void saveEvaluation()} title="Guardar" aria-label="Guardar evaluación"><Check size={14} /></button>
                                                                <button type="button" className="btn btn-outline-secondary" onClick={() => { setEditingEvaluationId(""); setEditingEvaluationName(""); }} title="Cancelar" aria-label="Cancelar"><X size={14} /></button>
                                                            </div>
                                                        ) : (
                                                            <div className="btn-group btn-group-sm">
                                                                <button type="button" className="btn btn-outline-primary" onClick={() => startEditEvaluation(evaluation)} title="Editar evaluación" aria-label="Editar evaluación"><Pencil size={14} /></button>
                                                                <button type="button" className="btn btn-outline-danger" onClick={() => void deleteEvaluation(evaluation)} title="Eliminar evaluación" aria-label="Eliminar evaluación"><Trash2 size={14} /></button>
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    </Card>

                    <Card className="border-0">
                        <h2 className="h5 fw-semibold mb-3">Método de captura</h2>
                        <div className="row g-3 mb-3">
                            <div className="col-md-6">
                                <button type="button" onClick={() => setMethod("camera")} className={`btn w-100 text-start p-3 ${method === "camera" ? "btn-primary" : "btn-outline-primary"}`}>
                                    <span className="d-flex align-items-center gap-2 fw-semibold"><Camera size={18} /> Cámara</span>
                                    <span className="d-block small mt-1">Captura en vivo desde dispositivo</span>
                                </button>
                            </div>
                            <div className="col-md-6">
                                <button type="button" onClick={() => setMethod("file")} className={`btn w-100 text-start p-3 ${method === "file" ? "btn-primary" : "btn-outline-primary"}`}>
                                    <span className="d-flex align-items-center gap-2 fw-semibold"><FileUp size={18} /> Archivo</span>
                                    <span className="d-block small mt-1">Sube una o varias fotos del examen</span>
                                </button>
                            </div>
                        </div>

                        <div className="border rounded-4 p-4 bg-light">
                            <p className="text-secondary mb-2">Carga de fotos</p>
                            <label className="btn btn-outline-primary d-inline-flex align-items-center gap-2 mb-2" htmlFor="exam-files-input">
                                <Upload size={18} /> Seleccionar fotos
                            </label>
                            <input id="exam-files-input" type="file" accept="image/*" multiple onChange={onSelectFiles} className="d-none" />
                            <p className="small text-secondary mb-0">
                                {method === "camera" && "Captura por cámara pendiente de integración."}
                                {method === "file" && "Formatos recomendados: JPG, PNG, WEBP."}
                                {!method && "Selecciona un método y carga fotos para continuar."}
                            </p>
                        </div>

                        {!hasRubric && selectedEvaluationId && (
                            <div className="alert alert-warning py-2 small mt-3 mb-0">
                                Esta evaluación no tiene pauta subida — las fotos se van a subir pero no se van a calificar automáticamente.
                            </div>
                        )}

                        <div className="mt-3 d-flex gap-2">
                            <Button onClick={() => void uploadFiles()} isLoading={isScanning} icon={<ScanLine size={18} />}>
                                {isScanning ? "Subiendo..." : "Subir fotos"}
                            </Button>
                            <Button variant="secondary" onClick={() => void saveResults()} isLoading={isSaving} icon={<Save size={18} />}>
                                Guardar resultados
                            </Button>
                        </div>

                        <div className="small text-secondary mt-2">
                            Subidas: {processedCount} / {uploadItems.length}
                        </div>
                    </Card>
                </div>

                <div className="col-12 col-xl-5">
                    <Card className="border-0 h-100">
                        <h2 className="h5 fw-semibold mb-3">Fotos cargadas</h2>
                        <div className="table-responsive">
                            <table className="table table-sm align-middle mb-0">
                                <thead>
                                    <tr>
                                        <th>Archivo</th>
                                        <th>Vista</th>
                                        <th>Alumno</th>
                                        <th>Estado</th>
                                        <th className="text-end">Acción</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {uploadItems.length === 0 && (
                                        <tr><td colSpan={5} className="text-secondary">No hay fotos cargadas.</td></tr>
                                    )}
                                    {uploadItems.map((item) => (
                                        <tr key={item.id}>
                                            <td>
                                                <div className="fw-semibold small">{item.file.name}</div>
                                                <div className="text-secondary small">{(item.file.size / 1024 / 1024).toFixed(2)} MB</div>
                                            </td>
                                            <td>
                                                {/* 21-sep-2026: next/image en vez de <img> — previewUrl es un
                                                blob: URL local (URL.createObjectURL), unoptimized porque el
                                                optimizador de Next no puede leer blob: URLs. */}
                                                <Image src={item.previewUrl} alt={item.file.name} width={48} height={48} unoptimized className="rounded object-fit-cover" />
                                            </td>
                                            <td>
                                                <select
                                                    className={`form-select form-select-sm ${item.studentId ? "" : "border-danger"}`}
                                                    value={item.studentId ?? ""}
                                                    onChange={(e) => assignStudent(item.id, e.target.value)}
                                                    aria-label={`Alumno para ${item.file.name}`}
                                                    disabled={students.length === 0}
                                                >
                                                    <option value="">— Sin asignar —</option>
                                                    {students.map((s) => (
                                                        <option key={s.id} value={s.id}>{s.name}</option>
                                                    ))}
                                                </select>
                                                {students.length === 0 && selectedEvaluationId && (
                                                    <div className="text-danger small mt-1">Este curso no tiene alumnos matriculados.</div>
                                                )}
                                            </td>
                                            <td>
                                                {item.status === "pending"    && <span className="badge text-bg-secondary">Pendiente</span>}
                                                {item.status === "processing" && <span className="badge text-bg-primary">Subiendo</span>}
                                                {item.status === "done"       && <span className="badge text-bg-success">Subido</span>}
                                                {item.status === "error"      && <span className="badge text-bg-danger">Error</span>}
                                                {item.errorMessage && <div className="text-danger mt-1 small">{item.errorMessage}</div>}
                                            </td>
                                            <td className="text-end">
                                                <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => removeItem(item.id)} aria-label={`Eliminar ${item.file.name}`}>
                                                    <Trash2 size={14} />
                                                </button>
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
