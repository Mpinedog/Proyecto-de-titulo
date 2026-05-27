"use client";
import { useEffect, useMemo, useState } from "react";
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
    name: string;
};

type UploadStatus = "pending" | "processing" | "done" | "error";

type UploadItem = {
    id: string;
    file: File;
    previewUrl: string;
    status: UploadStatus;
    extractedText: string;
    errorMessage?: string;
};

type ApiResult<T = unknown> = {
    success: boolean;
    error?: string;
} & T;

function toTitleCase(value: string): string {
    return value
        .toLowerCase()
        .split(" ")
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ");
}

function parseStudentFromFileName(fileName: string): { apellido: string; nombre: string } {
    const rawName = fileName.replace(/\.[^/.]+$/, "");
    const tokens = rawName
        .split(/[\s_-]+/)
        .map((part) => part.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ]/g, ""))
        .filter(Boolean);

    if (tokens.length >= 2) {
        return {
            apellido: toTitleCase(tokens[0]),
            nombre: toTitleCase(tokens.slice(1).join(" ")),
        };
    }

    return {
        apellido: toTitleCase(tokens[0] ?? "SinApellido"),
        nombre: "SinNombre",
    };
}

function fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result !== "string") {
                reject(new Error("No se pudo leer la imagen"));
                return;
            }
            const parts = reader.result.split(",");
            resolve(parts[1] ?? "");
        };
        reader.onerror = () => reject(new Error("Error leyendo archivo"));
        reader.readAsDataURL(file);
    });
}

async function parseJsonSafe<T>(response: Response): Promise<ApiResult<T>> {
    const rawText = await response.text();

    if (!rawText) {
        return {
            success: false,
            error: `Respuesta vacia del servidor (${response.status})`,
        };
    }

    try {
        return JSON.parse(rawText) as ApiResult<T>;
    } catch {
        return {
            success: false,
            error: `Respuesta invalida del servidor (${response.status})`,
        };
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

        const exists = preferredEvaluationId && nextEvaluations.some((evaluation) => evaluation.id === preferredEvaluationId);
        setSelectedEvaluationId(exists ? preferredEvaluationId : nextEvaluations[0].id);
    };

    useEffect(() => {
        void (async () => {
            await loadCourses();
        })();
    }, []);

    useEffect(() => {
        void (async () => {
            await loadEvaluations(selectedCourseId);
        })();
    }, [selectedCourseId]);

    useEffect(() => {
        return () => {
            uploadItems.forEach((item) => URL.revokeObjectURL(item.previewUrl));
        };
    }, [uploadItems]);

    const processedCount = useMemo(
        () => uploadItems.filter((item) => item.status === "done").length,
        [uploadItems],
    );

    const hasResults = uploadItems.some((item) => item.status === "done");

    const createCourse = async () => {
        const name = newCourseName.trim();
        if (!name) {
            alert("Ingresa un nombre de curso.");
            return;
        }

        const response = await fetch("/api/courses", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
        });
        const result = await parseJsonSafe<{ course: Course }>(response);

        if (!result.success) {
            alert(result.error ?? "No se pudo crear el curso.");
            return;
        }

        setNewCourseName("");
        await loadCourses(result.course.id);
    };

    const startEditCourse = (course: Course) => {
        setEditingCourseId(course.id);
        setEditingCourseName(course.name);
    };

    const saveCourse = async () => {
        const name = editingCourseName.trim();
        if (!editingCourseId || !name) {
            alert("Nombre de curso invalido.");
            return;
        }

        const response = await fetch(`/api/courses/${editingCourseId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
        });
        const result = await parseJsonSafe<{ course: Course }>(response);

        if (!result.success) {
            alert(result.error ?? "No se pudo actualizar el curso.");
            return;
        }

        setEditingCourseId("");
        setEditingCourseName("");
        await loadCourses(selectedCourseId);
    };

    const deleteCourse = async (course: Course) => {
        const confirmed = window.confirm(`Eliminar el curso \"${course.name}\" y todas sus evaluaciones?`);
        if (!confirmed) return;

        const response = await fetch(`/api/courses/${course.id}`, { method: "DELETE" });
        const result = await parseJsonSafe(response);
        if (!result.success) {
            alert(result.error ?? "No se pudo eliminar el curso.");
            return;
        }

        if (editingCourseId === course.id) {
            setEditingCourseId("");
            setEditingCourseName("");
        }
        await loadCourses();
    };

    const createEvaluation = async () => {
        const name = newEvaluationName.trim();
        if (!selectedCourseId) {
            alert("Selecciona un curso primero.");
            return;
        }
        if (!name) {
            alert("Ingresa un nombre de evaluacion.");
            return;
        }

        const response = await fetch("/api/evaluations", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ courseId: selectedCourseId, name }),
        });
        const result = await parseJsonSafe<{ evaluation: Evaluation }>(response);

        if (!result.success) {
            alert(result.error ?? "No se pudo crear la evaluacion.");
            return;
        }

        setNewEvaluationName("");
        await loadEvaluations(selectedCourseId, result.evaluation.id);
    };

    const startEditEvaluation = (evaluation: Evaluation) => {
        setEditingEvaluationId(evaluation.id);
        setEditingEvaluationName(evaluation.name);
    };

    const saveEvaluation = async () => {
        const name = editingEvaluationName.trim();
        if (!editingEvaluationId || !name) {
            alert("Nombre de evaluacion invalido.");
            return;
        }

        const response = await fetch(`/api/evaluations/${editingEvaluationId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
        });
        const result = await parseJsonSafe<{ evaluation: Evaluation }>(response);

        if (!result.success) {
            alert(result.error ?? "No se pudo actualizar la evaluacion.");
            return;
        }

        setEditingEvaluationId("");
        setEditingEvaluationName("");
        await loadEvaluations(selectedCourseId, selectedEvaluationId);
    };

    const deleteEvaluation = async (evaluation: Evaluation) => {
        const confirmed = window.confirm(`Eliminar la evaluacion \"${evaluation.name}\"?`);
        if (!confirmed) return;

        const response = await fetch(`/api/evaluations/${evaluation.id}`, { method: "DELETE" });
        const result = await parseJsonSafe(response);
        if (!result.success) {
            alert(result.error ?? "No se pudo eliminar la evaluacion.");
            return;
        }

        if (editingEvaluationId === evaluation.id) {
            setEditingEvaluationId("");
            setEditingEvaluationName("");
        }
        await loadEvaluations(selectedCourseId);
    };

    const onSelectFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files ?? []);
        if (files.length === 0) return;

        const imageFiles = files.filter((file) => file.type.startsWith("image/"));
        if (imageFiles.length === 0) {
            alert("Selecciona al menos una imagen valida (JPG, PNG, WEBP)");
            return;
        }

        const nextItems: UploadItem[] = imageFiles.map((file) => ({
            id: `${file.name}-${file.lastModified}-${file.size}`,
            file,
            previewUrl: URL.createObjectURL(file),
            status: "pending",
            extractedText: "",
        }));

        setUploadItems((previous) => [...previous, ...nextItems]);
        setMethod("file");
        event.target.value = "";
    };

    const removeItem = (id: string) => {
        setUploadItems((previous) => {
            const target = previous.find((item) => item.id === id);
            if (target) URL.revokeObjectURL(target.previewUrl);
            return previous.filter((item) => item.id !== id);
        });
    };

    const processImagesWithOCR = async () => {
        if (uploadItems.length === 0) {
            alert("Primero sube fotos de pruebas.");
            return;
        }

        setIsScanning(true);

        for (const currentItem of uploadItems) {
            setUploadItems((previous) =>
                previous.map((item) =>
                    item.id === currentItem.id ? { ...item, status: "processing", errorMessage: "" } : item,
                ),
            );

            try {
                const base64Image = await fileToBase64(currentItem.file);
                const response = await fetch("/api/ocr", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ image: base64Image }),
                });
                const result = await parseJsonSafe<{ text?: string }>(response);

                if (!result.success) {
                    throw new Error(result.error ?? "No se pudo procesar");
                }

                setUploadItems((previous) =>
                    previous.map((item) =>
                        item.id === currentItem.id
                            ? {
                                ...item,
                                status: "done",
                                extractedText: result.text ?? "",
                            }
                            : item,
                    ),
                );
            } catch (error) {
                setUploadItems((previous) =>
                    previous.map((item) =>
                        item.id === currentItem.id
                            ? {
                                ...item,
                                status: "error",
                                extractedText: "",
                                errorMessage: error instanceof Error ? error.message : "Error OCR",
                            }
                            : item,
                    ),
                );
            }
        }

        setIsScanning(false);
    };

    const saveResults = async () => {
        if (!selectedCourseId || !selectedEvaluationId) {
            alert("Selecciona curso y evaluacion antes de guardar.");
            return;
        }

        const records = uploadItems
            .filter((item) => item.status === "done" && item.extractedText.trim().length > 0)
            .map((item) => {
                const student = parseStudentFromFileName(item.file.name);
                return {
                    apellido: student.apellido,
                    nombre: student.nombre,
                    fileName: item.file.name,
                    textoExtraido: item.extractedText,
                };
            });

        if (records.length === 0) {
            alert("No hay resultados OCR para guardar.");
            return;
        }

        setIsSaving(true);

        try {
            const response = await fetch("/api/records/batch", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    courseId: selectedCourseId,
                    evaluationId: selectedEvaluationId,
                    records,
                }),
            });

            const result = await parseJsonSafe<{ saved?: number }>(response);
            if (!result.success) {
                throw new Error(result.error ?? "No se pudieron guardar los resultados");
            }

            alert(`Se guardaron ${result.saved} resultados correctamente.`);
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
                <p className="text-secondary mb-0">Sube fotos de pruebas, ejecuta OCR y guarda resultados por evaluacion.</p>
            </div>

            <div className="row g-3">
                <div className="col-12 col-xl-7">
                    <Card className="border-0 mb-3">
                        <h2 className="h5 fw-semibold mb-3">Datos academicos</h2>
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
                                        <option key={course.id} value={course.id}>
                                            {course.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="col-md-6">
                                <label className="form-label">Evaluacion</label>
                                <select
                                    className="form-select"
                                    aria-label="Evaluacion"
                                    title="Evaluacion"
                                    value={selectedEvaluationId}
                                    onChange={(event) => setSelectedEvaluationId(event.target.value)}
                                    disabled={!selectedCourseId}
                                >
                                    <option value="">Selecciona evaluacion</option>
                                    {evaluations.map((evaluation) => (
                                        <option key={evaluation.id} value={evaluation.id}>
                                            {evaluation.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="col-md-6">
                                <label className="form-label">Crear curso</label>
                                <div className="input-group">
                                    <input
                                        type="text"
                                        className="form-control"
                                        placeholder="Ej: Filosofia I"
                                        value={newCourseName}
                                        onChange={(event) => setNewCourseName(event.target.value)}
                                    />
                                    <button
                                        type="button"
                                        className="btn btn-outline-primary"
                                        onClick={createCourse}
                                        title="Crear curso"
                                        aria-label="Crear curso"
                                    >
                                        <Plus size={16} />
                                    </button>
                                </div>
                            </div>

                            <div className="col-md-6">
                                <label className="form-label">Crear evaluacion</label>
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
                                        onClick={createEvaluation}
                                        disabled={!selectedCourseId}
                                        title="Crear evaluacion"
                                        aria-label="Crear evaluacion"
                                    >
                                        <Plus size={16} />
                                    </button>
                                </div>
                            </div>
                        </div>

                        <div className="row g-3 mt-1">
                            <div className="col-md-6">
                                <h3 className="h6 mb-2">Gestion de cursos</h3>
                                <div className="table-responsive">
                                    <table className="table table-sm align-middle">
                                        <tbody>
                                            {courses.length === 0 && (
                                                <tr>
                                                    <td className="text-secondary">Sin cursos.</td>
                                                </tr>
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
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-success"
                                                                    onClick={saveCourse}
                                                                    title="Guardar curso"
                                                                    aria-label="Guardar curso"
                                                                >
                                                                    <Check size={14} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-secondary"
                                                                    onClick={() => {
                                                                        setEditingCourseId("");
                                                                        setEditingCourseName("");
                                                                    }}
                                                                    title="Cancelar edicion de curso"
                                                                    aria-label="Cancelar edicion de curso"
                                                                >
                                                                    <X size={14} />
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <div className="btn-group btn-group-sm">
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-primary"
                                                                    onClick={() => startEditCourse(course)}
                                                                    title="Editar curso"
                                                                    aria-label="Editar curso"
                                                                >
                                                                    <Pencil size={14} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-danger"
                                                                    onClick={() => deleteCourse(course)}
                                                                    title="Eliminar curso"
                                                                    aria-label="Eliminar curso"
                                                                >
                                                                    <Trash2 size={14} />
                                                                </button>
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
                                <h3 className="h6 mb-2">Gestion de evaluaciones</h3>
                                <div className="table-responsive">
                                    <table className="table table-sm align-middle">
                                        <tbody>
                                            {evaluations.length === 0 && (
                                                <tr>
                                                    <td className="text-secondary">Sin evaluaciones.</td>
                                                </tr>
                                            )}
                                            {evaluations.map((evaluation) => (
                                                <tr key={evaluation.id}>
                                                    <td>
                                                        {editingEvaluationId === evaluation.id ? (
                                                            <input
                                                                className="form-control form-control-sm"
                                                                value={editingEvaluationName}
                                                                onChange={(event) => setEditingEvaluationName(event.target.value)}
                                                                placeholder="Nombre de la evaluacion"
                                                                title="Nombre de la evaluacion"
                                                            />
                                                        ) : (
                                                            <span className={selectedEvaluationId === evaluation.id ? "fw-semibold" : ""}>
                                                                {evaluation.name}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="text-end">
                                                        {editingEvaluationId === evaluation.id ? (
                                                            <div className="btn-group btn-group-sm">
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-success"
                                                                    onClick={saveEvaluation}
                                                                    title="Guardar evaluacion"
                                                                    aria-label="Guardar evaluacion"
                                                                >
                                                                    <Check size={14} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-secondary"
                                                                    onClick={() => {
                                                                        setEditingEvaluationId("");
                                                                        setEditingEvaluationName("");
                                                                    }}
                                                                    title="Cancelar edicion de evaluacion"
                                                                    aria-label="Cancelar edicion de evaluacion"
                                                                >
                                                                    <X size={14} />
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <div className="btn-group btn-group-sm">
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-primary"
                                                                    onClick={() => startEditEvaluation(evaluation)}
                                                                    title="Editar evaluacion"
                                                                    aria-label="Editar evaluacion"
                                                                >
                                                                    <Pencil size={14} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-danger"
                                                                    onClick={() => deleteEvaluation(evaluation)}
                                                                    title="Eliminar evaluacion"
                                                                    aria-label="Eliminar evaluacion"
                                                                >
                                                                    <Trash2 size={14} />
                                                                </button>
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
                        <h2 className="h5 fw-semibold mb-3">Metodo de captura</h2>
                        <div className="row g-3 mb-3">
                            <div className="col-md-6">
                                <button
                                    type="button"
                                    onClick={() => setMethod("camera")}
                                    className={`btn w-100 text-start p-3 ${method === "camera" ? "btn-primary" : "btn-outline-primary"}`}
                                >
                                    <span className="d-flex align-items-center gap-2 fw-semibold"><Camera size={18} /> Camara</span>
                                    <span className="d-block small mt-1">Captura en vivo desde dispositivo</span>
                                </button>
                            </div>
                            <div className="col-md-6">
                                <button
                                    type="button"
                                    onClick={() => setMethod("file")}
                                    className={`btn w-100 text-start p-3 ${method === "file" ? "btn-primary" : "btn-outline-primary"}`}
                                >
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
                            <input
                                id="exam-files-input"
                                type="file"
                                accept="image/*"
                                multiple
                                onChange={onSelectFiles}
                                className="d-none"
                            />

                            <p className="small text-secondary mb-0">
                                {method === "camera" && "Captura por camara pendiente de integracion."}
                                {method === "file" && "Formatos recomendados: JPG, PNG, WEBP."}
                                {!method && "Selecciona un metodo y carga fotos para continuar."}
                            </p>
                        </div>

                        <div className="mt-3 d-flex gap-2">
                            <Button onClick={processImagesWithOCR} isLoading={isScanning} icon={<ScanLine size={18} />}>
                                {isScanning ? "Procesando OCR..." : "Escanear fotos"}
                            </Button>
                            <Button
                                variant="secondary"
                                onClick={saveResults}
                                isLoading={isSaving}
                                icon={<Save size={18} />}
                            >
                                Guardar resultados
                            </Button>
                        </div>

                        <div className="small text-secondary mt-2">
                            Procesadas: {processedCount} / {uploadItems.length}
                        </div>
                    </Card>
                </div>

                <div className="col-12 col-xl-5">
                    <Card className="border-0 h-100">
                        <h2 className="h5 fw-semibold mb-3">Fotos cargadas y estado OCR</h2>
                        <div className="table-responsive">
                            <table className="table table-sm align-middle mb-0">
                                <thead>
                                    <tr>
                                        <th>Archivo</th>
                                        <th>Vista</th>
                                        <th>Estado</th>
                                        <th className="text-end">Accion</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {uploadItems.length === 0 && (
                                        <tr>
                                            <td colSpan={4} className="text-secondary">No hay fotos cargadas.</td>
                                        </tr>
                                    )}

                                    {uploadItems.map((item) => (
                                        <tr key={item.id}>
                                            <td>
                                                <div className="fw-semibold small">{item.file.name}</div>
                                                <div className="text-secondary small">
                                                    {(item.file.size / 1024 / 1024).toFixed(2)} MB
                                                </div>
                                            </td>
                                            <td>
                                                <img
                                                    src={item.previewUrl}
                                                    alt={item.file.name}
                                                    width={48}
                                                    height={48}
                                                    className="rounded object-fit-cover"
                                                />
                                            </td>
                                            <td>
                                                {item.status === "pending" && <span className="badge text-bg-secondary">Pendiente</span>}
                                                {item.status === "processing" && <span className="badge text-bg-primary">OCR</span>}
                                                {item.status === "done" && <span className="badge text-bg-success">Completado</span>}
                                                {item.status === "error" && <span className="badge text-bg-danger">Error</span>}
                                                {item.errorMessage && (
                                                    <div className="text-danger mt-1 small">
                                                        {item.errorMessage}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="text-end">
                                                <button
                                                    type="button"
                                                    className="btn btn-sm btn-outline-danger"
                                                    onClick={() => removeItem(item.id)}
                                                    aria-label={`Eliminar ${item.file.name}`}
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        {hasResults && (
                            <div className="mt-3">
                                <label className="form-label fw-semibold" htmlFor="ocr-preview-text">
                                    Vista previa OCR (primer resultado)
                                </label>
                                <textarea
                                    id="ocr-preview-text"
                                    className="form-control"
                                    rows={5}
                                    readOnly
                                    value={uploadItems.find((item) => item.status === "done")?.extractedText ?? ""}
                                />
                            </div>
                        )}
                    </Card>
                </div>
            </div>
        </div>
    );
}
