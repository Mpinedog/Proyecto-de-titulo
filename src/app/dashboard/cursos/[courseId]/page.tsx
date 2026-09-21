"use client";
import { use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BookOpen, Plus, Users, FileText, Package, Upload, X, CheckCircle, BarChart2, Trash2, Download } from "lucide-react";
import { Card, Button, Modal } from "@/components/common";
import { exportGradebookExcel } from "@/lib/excelExport";

type Student = { id: string; name: string; email: string };
type Enrollment = { id: string; student: Student };
type SubmissionGrading = { id: string; status: string; aiGrade: string | number | null; finalGrade: string | number | null } | null;
type AssessmentSub = { id: string; grading: SubmissionGrading };
type Assessment = {
    id: string;
    title: string;
    description: string | null;
    maxTotalScore: string | number;
    _count: { submissions: number; rubricCriteria: number };
    submissions: AssessmentSub[];
};
type Material = { id: string; title: string; fileUrl: string };
type Course = {
    id: string;
    code: string;
    name: string;
    semester: string;
    professor: { id: string; name: string; email: string };
    assessments: Assessment[];
    enrollments: Enrollment[];
    materials: Material[];
};

type StudentRow = { rut: string; nombre: string; email: string };
type ImportResult = { newUsers: number; newEnrollments: number; alreadyEnrolled: number; errors: Array<{ record: string; error: string }> };

type GradeEntry = { grade: number | null; status: string } | null;
type AssessmentCol = { id: string; title: string; maxTotalScore: number };
type StudentGradeRow = {
    id: string; name: string; email: string;
    grades: Record<string, GradeEntry>;
    average: number | null;
};
type GradesData = {
    assessments: AssessmentCol[];
    students: StudentGradeRow[];
    assessmentAverages: Record<string, number | null>;
    overallAverage: number | null;
};

function statusClass(status: string) {
    if (status === "AI_GRADED") return "bg-warning-subtle text-warning";
    if (status === "HUMAN_AUDITED") return "bg-info-subtle text-info";
    if (status === "PUBLISHED") return "bg-success-subtle text-success";
    return "bg-secondary-subtle text-secondary";
}

function statusLabel(status: string) {
    const m: Record<string, string> = {
        PENDING: "Pendiente", AI_GRADED: "IA lista", HUMAN_AUDITED: "Auditado", PUBLISHED: "Publicado",
    };
    return m[status] ?? status;
}

// Mirrors the server-side formatName so the preview shows exactly what will be stored.
function formatStudentName(raw: string): string {
    return raw
        .replace(/[/\\]/g, " ")          // slash/backslash → space
        .replace(/\s+/g, " ")            // collapse multiple spaces
        .trim()
        .toLowerCase()
        .replace(/(?:^|\s)\S/g, (c) => c.toUpperCase()); // title-case (handles ñ, á, etc.)
}

const RUT_HEADER = /^rut$/i;
const NAME_HEADER = /nombre|name|alumno|estudiante/i;
const EMAIL_HEADER = /correo|email|mail/i;

// 10-sep-2026: el archivo puede traer una columna de correo; si viene, ese es
// el correo real del alumno. Si no viene, el backend cae al respaldo
// <rut>@alumnos.examai.cl (ver studentIdentity.ts).
function parseCSV(text: string): StudentRow[] {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return [];

    const header = lines[0].split(",").map((h) => h.trim());
    const hasHeader = header.some((h) => RUT_HEADER.test(h) || NAME_HEADER.test(h) || EMAIL_HEADER.test(h));

    // Sin encabezado se asume el formato viejo: RUT,Nombre (el nombre puede
    // llevar comas, así que se toma todo lo que sigue a la primera).
    if (!hasHeader) {
        return lines.flatMap((line) => {
            const comma = line.indexOf(",");
            if (comma === -1) return [];
            const rut = line.slice(0, comma).trim();
            const nombre = formatStudentName(line.slice(comma + 1).trim());
            return rut && nombre ? [{ rut, nombre, email: "" }] : [];
        });
    }

    const rutIdx = header.findIndex((h) => RUT_HEADER.test(h));
    const nameIdx = header.findIndex((h) => NAME_HEADER.test(h));
    const emailIdx = header.findIndex((h) => EMAIL_HEADER.test(h));

    return lines.slice(1).flatMap((line) => {
        const cells = line.split(",").map((c) => c.trim());
        const rut = rutIdx >= 0 ? (cells[rutIdx] ?? "") : "";
        const nombre = formatStudentName(nameIdx >= 0 ? (cells[nameIdx] ?? "") : "");
        const email = emailIdx >= 0 ? (cells[emailIdx] ?? "").toLowerCase() : "";
        if (!nombre) return [];
        if (!rut && !email) return [];
        return [{ rut, nombre, email }];
    });
}

async function parseXLSX(buffer: ArrayBuffer): Promise<StudentRow[]> {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(buffer, { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<Record<string, string>>(ws, { defval: "" });
    return rows.flatMap((row) => {
        const keys = Object.keys(row);
        const rutKey = keys.find((k) => RUT_HEADER.test(k.trim()));
        const nameKey = keys.find((k) => NAME_HEADER.test(k));
        const emailKey = keys.find((k) => EMAIL_HEADER.test(k));
        if (!nameKey) return [];
        const rut = rutKey ? (row[rutKey]?.toString().trim() ?? "") : "";
        const nombre = formatStudentName(row[nameKey]?.toString().trim() ?? "");
        const email = emailKey ? (row[emailKey]?.toString().trim().toLowerCase() ?? "") : "";
        if (!nombre) return [];
        if (!rut && !email) return [];
        return [{ rut, nombre, email }];
    });
}

export default function CursoDetallePage({ params }: { params: Promise<{ courseId: string }> }) {
    const { courseId } = use(params);
    const [tab, setTab] = useState<"evaluaciones" | "alumnos" | "materiales" | "notas">("evaluaciones");
    const [course, setCourse] = useState<Course | null>(null);
    const [loading, setLoading] = useState(true);

    // Import state
    const [importOpen, setImportOpen] = useState(false);
    const [clearConfirm, setClearConfirm] = useState(false);
    const [clearing, setClearing] = useState(false);
    const [pendingStudents, setPendingStudents] = useState<StudentRow[]>([]);
    const [parseError, setParseError] = useState<string | null>(null);
    const [importing, setImporting] = useState(false);
    const [importResult, setImportResult] = useState<ImportResult | null>(null);
    const [dragOver, setDragOver] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Matrícula manual (10-sep-2026): antes solo se podía inscribir por import
    // CSV/XLSX, así que un curso nuevo quedaba sin alumnos y no se podía
    // ingresar ninguna entrega.
    const [addRut, setAddRut] = useState("");
    const [addNombre, setAddNombre] = useState("");
    const [addEmail, setAddEmail] = useState("");
    const [adding, setAdding] = useState(false);
    const [addError, setAddError] = useState("");
    const [addOk, setAddOk] = useState("");
    const [removingId, setRemovingId] = useState("");

    const [gradesLoading, setGradesLoading] = useState(false);
    const [gradesData, setGradesData] = useState<GradesData | null>(null);

    // Material upload state
    const [matFile, setMatFile] = useState<File | null>(null);
    const [matTitle, setMatTitle] = useState("");
    const [matUploading, setMatUploading] = useState(false);
    const [matError, setMatError] = useState("");
    const matInputRef = useRef<HTMLInputElement>(null);

    const loadCourse = useCallback(async () => {
        setLoading(true);
        const res = await fetch(`/api/courses/${courseId}`);
        const data = await res.json() as { success: boolean; course?: Course };
        if (data.success && data.course) setCourse(data.course);
        setLoading(false);
    }, [courseId]);

    useEffect(() => { void loadCourse(); }, [loadCourse]);

    const loadGrades = useCallback(async () => {
        setGradesLoading(true);
        try {
            const res = await fetch(`/api/courses/${courseId}/grades`);
            const data = await res.json() as { success: boolean } & GradesData;
            if (data.success) setGradesData(data);
        } finally {
            setGradesLoading(false);
        }
    }, [courseId]);

    useEffect(() => { if (tab === "notas") void loadGrades(); }, [tab, loadGrades]);

    const handleFile = useCallback(async (file: File) => {
        setParseError(null);
        setPendingStudents([]);
        setImportResult(null);
        try {
            let students: StudentRow[] = [];
            if (file.name.endsWith(".csv") || file.type === "text/csv") {
                const text = await file.text();
                students = parseCSV(text);
            } else {
                const buffer = await file.arrayBuffer();
                students = await parseXLSX(buffer);
            }
            if (students.length === 0) {
                setParseError("No se encontraron filas válidas. Asegúrate de que el archivo tenga columnas RUT y Nombre.");
            } else {
                setPendingStudents(students);
            }
        } catch {
            setParseError("No se pudo leer el archivo. Verifica que sea CSV o XLSX válido.");
        }
    }, []);

    const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) void handleFile(file);
        e.target.value = "";
    }, [handleFile]);

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files[0];
        if (file) void handleFile(file);
    }, [handleFile]);

    const handleImport = useCallback(async () => {
        if (pendingStudents.length === 0) return;
        setImporting(true);
        try {
            const res = await fetch(`/api/courses/${courseId}/enrollments/import`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ students: pendingStudents }),
            });
            const data = await res.json() as {
                success: boolean;
                newUsers?: number;
                newEnrollments?: number;
                alreadyEnrolled?: number;
                errors?: Array<{ record: string; error: string }>;
                error?: string;
            };
            if (data.success) {
                setImportResult({
                    newUsers: data.newUsers ?? 0,
                    newEnrollments: data.newEnrollments ?? 0,
                    alreadyEnrolled: data.alreadyEnrolled ?? 0,
                    errors: data.errors ?? [],
                });
                setPendingStudents([]);
                void loadCourse();
            } else {
                setParseError(data.error ?? "Error al importar");
            }
        } catch {
            setParseError("Error de red al importar");
        } finally {
            setImporting(false);
        }
    }, [courseId, pendingStudents, loadCourse]);

    const handleAddStudent = useCallback(async () => {
        const rut = addRut.trim();
        const nombre = addNombre.trim();
        const email = addEmail.trim();
        setAddError("");
        setAddOk("");
        if (!nombre || !email) { setAddError("Ingresa nombre y correo."); return; }

        setAdding(true);
        try {
            const res = await fetch(`/api/courses/${courseId}/enrollments`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ nombre, email, rut: rut || undefined }),
            });
            const data = await res.json() as {
                success: boolean;
                enrollment?: { student: { name: string } };
                createdUser?: boolean;
                error?: string;
            };
            if (!data.success) { setAddError(data.error ?? "No se pudo inscribir al alumno."); return; }

            setAddOk(
                `${data.enrollment?.student.name ?? nombre} inscrito` +
                (data.createdUser ? " (cuenta creada)." : " (ya tenía cuenta)."),
            );
            setAddRut("");
            setAddNombre("");
            setAddEmail("");
            void loadCourse();
        } catch {
            setAddError("Error de red al inscribir.");
        } finally {
            setAdding(false);
        }
    }, [courseId, addRut, addNombre, addEmail, loadCourse]);

    const handleRemoveStudent = useCallback(async (enrollmentId: string) => {
        setAddError("");
        setAddOk("");
        setRemovingId(enrollmentId);
        try {
            const res = await fetch(`/api/courses/${courseId}/enrollments?enrollmentId=${enrollmentId}`, { method: "DELETE" });
            const data = await res.json() as { success: boolean; error?: string };
            if (!data.success) { setAddError(data.error ?? "No se pudo quitar al alumno."); return; }
            void loadCourse();
        } catch {
            setAddError("Error de red al quitar al alumno.");
        } finally {
            setRemovingId("");
        }
    }, [courseId, loadCourse]);

    const handleClearAll = useCallback(async () => {
        setClearing(true);
        try {
            await fetch(`/api/courses/${courseId}/enrollments`, { method: "DELETE" });
            setClearConfirm(false);
            void loadCourse();
        } finally {
            setClearing(false);
        }
    }, [courseId, loadCourse]);

    const closeImport = useCallback(() => {
        setImportOpen(false);
        setPendingStudents([]);
        setParseError(null);
        setImportResult(null);
    }, []);

    async function handleUploadMaterial() {
        if (!matFile || !matTitle.trim()) return;
        setMatUploading(true);
        setMatError("");
        try {
            const fd = new FormData();
            fd.append("file", matFile);
            fd.append("evaluationId", `material-${courseId}`);
            const upRes = await fetch("/api/upload", { method: "POST", body: fd });
            const upData = await upRes.json() as { success: boolean; url?: string; error?: string };
            if (!upData.success || !upData.url) { setMatError(upData.error ?? "Error al subir archivo."); return; }

            const createRes = await fetch(`/api/courses/${courseId}/materials`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ title: matTitle.trim(), fileUrl: upData.url }),
            });
            const createData = await createRes.json() as { success: boolean; error?: string };
            if (!createData.success) { setMatError(createData.error ?? "Error al guardar material."); return; }

            setMatFile(null);
            setMatTitle("");
            void loadCourse();
        } finally {
            setMatUploading(false);
        }
    }

    async function handleDeleteMaterial(materialId: string) {
        await fetch(`/api/courses/${courseId}/materials/${materialId}`, { method: "DELETE" });
        void loadCourse();
    }

    if (loading) {
        return <div className="d-flex justify-content-center py-5"><div className="spinner-border text-primary" role="status" /></div>;
    }
    if (!course) {
        return <p className="text-secondary">Curso no encontrado.</p>;
    }

    const gradedCount = (a: Assessment) => a.submissions.filter((s) => s.grading !== null).length;

    return (
        <div className="container-fluid px-0">
            <Link href="/dashboard/cursos" className="btn btn-link text-decoration-none ps-0 mb-2 d-inline-flex align-items-center gap-2">
                <ArrowLeft size={16} /> Cursos
            </Link>

            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start gap-3 mb-4">
                <div>
                    <div className="d-flex align-items-center gap-2 mb-1">
                        <BookOpen size={20} className="text-primary" />
                        <span className="text-secondary small">{course.code} &middot; {course.semester}</span>
                    </div>
                    <h1 className="h2 fw-bold mb-1">{course.name}</h1>
                    <p className="text-secondary mb-0">
                        Profesor: {course.professor.name} &middot; {course.enrollments.length} estudiantes &middot; {course.assessments.length} evaluaciones
                    </p>
                </div>
                <Link href={`/dashboard/cursos/${courseId}/evaluaciones/nueva`} className="text-decoration-none">
                    <Button>
                        <Plus size={16} /> Nueva evaluación
                    </Button>
                </Link>
            </div>

            <ul className="nav nav-tabs mb-4">
                <li className="nav-item">
                    <button type="button" className={`nav-link d-flex align-items-center gap-2 ${tab === "evaluaciones" ? "active" : ""}`} onClick={() => setTab("evaluaciones")}>
                        <FileText size={15} /> Evaluaciones
                        <span className="badge text-bg-secondary">{course.assessments.length}</span>
                    </button>
                </li>
                <li className="nav-item">
                    <button type="button" className={`nav-link d-flex align-items-center gap-2 ${tab === "alumnos" ? "active" : ""}`} onClick={() => setTab("alumnos")}>
                        <Users size={15} /> Alumnos
                        <span className="badge text-bg-secondary">{course.enrollments.length}</span>
                    </button>
                </li>
                <li className="nav-item">
                    <button type="button" className={`nav-link d-flex align-items-center gap-2 ${tab === "materiales" ? "active" : ""}`} onClick={() => setTab("materiales")}>
                        <Package size={15} /> Material RAG
                        <span className="badge text-bg-secondary">{course.materials.length}</span>
                    </button>
                </li>
                <li className="nav-item">
                    <button type="button" className={`nav-link d-flex align-items-center gap-2 ${tab === "notas" ? "active" : ""}`} onClick={() => setTab("notas")}>
                        <BarChart2 size={15} /> Notas
                    </button>
                </li>
            </ul>

            {tab === "evaluaciones" && (
                <Card className="border-0">
                    {course.assessments.length === 0 ? (
                        <div className="text-center py-5">
                            <FileText size={40} className="text-secondary mb-2" />
                            <p className="text-secondary mb-3">Sin evaluaciones para este curso.</p>
                            <Link href={`/dashboard/cursos/${courseId}/evaluaciones/nueva`} className="btn btn-primary btn-sm">
                                Crear primera evaluación
                            </Link>
                        </div>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0">
                                <thead>
                                    <tr>
                                        <th>Evaluación</th>
                                        <th className="text-center">Entregas</th>
                                        <th className="text-center">Calificados</th>
                                        <th className="text-center">Criterios</th>
                                        <th className="text-end">Acción</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {course.assessments.map((a) => {
                                        const total = a._count.submissions;
                                        const graded = gradedCount(a);
                                        const allGraded = graded === total && total > 0;
                                        const aiGraded = a.submissions.filter((s) => s.grading?.status === "AI_GRADED").length;
                                        return (
                                            <tr key={a.id}>
                                                <td>
                                                    <div className="fw-medium">{a.title}</div>
                                                    {a.description && <div className="text-secondary small">{a.description}</div>}
                                                </td>
                                                <td className="text-center">{total}</td>
                                                <td className="text-center">
                                                    <span className={`app-soft-badge ${allGraded ? "bg-success-subtle text-success" : aiGraded > 0 ? "bg-warning-subtle text-warning" : "bg-secondary-subtle text-secondary"}`}>
                                                        {graded}/{total}
                                                    </span>
                                                </td>
                                                <td className="text-center">{a._count.rubricCriteria}</td>
                                                <td className="text-end d-flex gap-1 justify-content-end">
                                                    {aiGraded > 0 && (
                                                        <Link href={`/dashboard/evaluaciones/${a.id}`} className="btn btn-warning btn-sm">
                                                            Auditar ({aiGraded})
                                                        </Link>
                                                    )}
                                                    <Link href={`/dashboard/evaluaciones/${a.id}`} className="btn btn-outline-primary btn-sm">
                                                        Ver
                                                    </Link>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>
            )}

            {tab === "alumnos" && (
                <div>
                    <div className="d-flex justify-content-between align-items-center mb-3">
                        <span className="fw-semibold">
                            {course.enrollments.length} alumno{course.enrollments.length !== 1 ? "s" : ""} inscrito{course.enrollments.length !== 1 ? "s" : ""}
                        </span>
                        <div className="d-flex gap-2 align-items-center">
                            {clearConfirm ? (
                                <>
                                    <span className="text-danger small fw-medium">¿Eliminar todos los alumnos?</span>
                                    <Button variant="secondary" size="sm" onClick={() => setClearConfirm(false)}>
                                        Cancelar
                                    </Button>
                                    <button
                                        type="button"
                                        className="btn btn-danger btn-sm d-inline-flex align-items-center gap-1"
                                        disabled={clearing}
                                        onClick={() => void handleClearAll()}
                                    >
                                        {clearing
                                            ? <span className="spinner-border spinner-border-sm" role="status" />
                                            : <X size={13} />
                                        }
                                        Sí, eliminar
                                    </button>
                                </>
                            ) : (
                                <>
                                    {course.enrollments.length > 0 && (
                                        <Button variant="secondary" size="sm" onClick={() => setClearConfirm(true)}>
                                            <X size={14} /> Limpiar lista
                                        </Button>
                                    )}
                                    <Button variant="outlined" size="sm" onClick={() => setImportOpen(true)}>
                                        <Upload size={14} /> Importar alumnos
                                    </Button>
                                </>
                            )}
                        </div>
                    </div>

                    {/* Matrícula manual — mismo formato de email/nombre que el import */}
                    <Card className="border-0 mb-3">
                        <h2 className="h6 fw-semibold mb-1">Inscribir un alumno</h2>
                        <p className="text-secondary small mb-3">
                            Si el correo ya tiene cuenta se reutiliza; si no, se crea. Para listas largas usa &quot;Importar alumnos&quot;.
                        </p>
                        <div className="row g-2 align-items-end">
                            <div className="col-12 col-md-4">
                                <label className="form-label small mb-1" htmlFor="add-nombre">
                                    Nombre completo <span className="text-danger">*</span>
                                </label>
                                <input
                                    id="add-nombre"
                                    className="form-control form-control-sm"
                                    placeholder="Ej: Ana Pérez Soto"
                                    value={addNombre}
                                    onChange={(e) => setAddNombre(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === "Enter") void handleAddStudent(); }}
                                />
                            </div>
                            <div className="col-12 col-md-4">
                                <label className="form-label small mb-1" htmlFor="add-email">
                                    Correo <span className="text-danger">*</span>
                                </label>
                                <input
                                    id="add-email"
                                    type="email"
                                    className="form-control form-control-sm"
                                    placeholder="ana.perez@miuandes.cl"
                                    value={addEmail}
                                    onChange={(e) => setAddEmail(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === "Enter") void handleAddStudent(); }}
                                />
                            </div>
                            <div className="col-12 col-md-2">
                                <label className="form-label small mb-1" htmlFor="add-rut">RUT (opcional)</label>
                                <input
                                    id="add-rut"
                                    className="form-control form-control-sm"
                                    placeholder="12345678-9"
                                    value={addRut}
                                    onChange={(e) => setAddRut(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === "Enter") void handleAddStudent(); }}
                                />
                            </div>
                            <div className="col-12 col-md-2 d-grid">
                                <button
                                    type="button"
                                    className="btn btn-primary btn-sm d-flex align-items-center justify-content-center gap-1"
                                    disabled={adding || !addEmail.trim() || !addNombre.trim()}
                                    onClick={() => void handleAddStudent()}
                                >
                                    {adding
                                        ? <span className="spinner-border spinner-border-sm" role="status" />
                                        : <Plus size={14} />
                                    }
                                    Agregar
                                </button>
                            </div>
                        </div>
                        {addError && <div className="alert alert-danger py-2 small mb-0 mt-3">{addError}</div>}
                        {addOk && <div className="alert alert-success py-2 small mb-0 mt-3">{addOk}</div>}
                    </Card>

                    <Card className="border-0">
                        {course.enrollments.length === 0 ? (
                            <div className="text-center py-5">
                                <Users size={40} className="text-secondary mb-2" />
                                <p className="text-secondary mb-3">Sin alumnos inscritos en este curso.</p>
                                <p className="text-secondary small mb-3">
                                    Agrega uno con el formulario de arriba, o importa la lista completa.
                                </p>
                                <Button variant="outlined" size="sm" onClick={() => setImportOpen(true)}>
                                    <Upload size={14} /> Importar desde archivo
                                </Button>
                            </div>
                        ) : (
                            <div className="table-responsive">
                                <table className="table table-hover align-middle mb-0">
                                    <thead>
                                        <tr>
                                            <th>#</th>
                                            <th>Nombre</th>
                                            <th>Correo</th>
                                            <th><span className="visually-hidden">Acción</span></th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {course.enrollments.map((e, i) => (
                                            <tr key={e.id}>
                                                <td className="text-secondary">{i + 1}</td>
                                                <td className="fw-medium">{e.student.name}</td>
                                                <td className="text-secondary">{e.student.email}</td>
                                                <td className="text-end">
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm btn-outline-danger"
                                                        disabled={removingId === e.id}
                                                        aria-label={`Quitar a ${e.student.name} del curso`}
                                                        title="Quitar del curso"
                                                        onClick={() => void handleRemoveStudent(e.id)}
                                                    >
                                                        {removingId === e.id
                                                            ? <span className="spinner-border spinner-border-sm" role="status" />
                                                            : <X size={13} />
                                                        }
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {tab === "materiales" && (
                <div className="row g-3">
                    {/* Upload form */}
                    <div className="col-12 col-lg-4">
                        <Card className="border-0">
                            <h2 className="h6 fw-semibold mb-3">Subir material</h2>
                            <input
                                ref={matInputRef}
                                type="file"
                                accept=".pdf,.doc,.docx"
                                className="d-none"
                                aria-label="Seleccionar archivo de material RAG"
                                onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) { setMatFile(f); if (!matTitle) setMatTitle(f.name.replace(/\.[^.]+$/, "")); }
                                    e.target.value = "";
                                }}
                            />
                            <div
                                className={`import-drop-zone border rounded-3 text-center py-4 px-3 mb-3 ${matFile ? "border-success bg-success-subtle" : ""}`}
                                onClick={() => matInputRef.current?.click()}
                            >
                                {matFile ? (
                                    <>
                                        <FileText size={28} className="text-success mb-1" />
                                        <p className="fw-medium small mb-0 text-success">{matFile.name}</p>
                                        <p className="text-secondary small mb-0">{(matFile.size / 1024).toFixed(0)} KB</p>
                                    </>
                                ) : (
                                    <>
                                        <Upload size={28} className="text-secondary mb-1" />
                                        <p className="fw-medium small mb-1">Arrastra o haz clic</p>
                                        <p className="text-secondary small mb-0">.pdf, .doc, .docx</p>
                                    </>
                                )}
                            </div>
                            <div className="mb-3">
                                <label className="form-label small fw-medium">Título del material</label>
                                <input
                                    className="form-control"
                                    placeholder="Ej: Apuntes Unidad 1"
                                    value={matTitle}
                                    onChange={(e) => setMatTitle(e.target.value)}
                                />
                            </div>
                            {matError && <div className="alert alert-danger py-2 small mb-3">{matError}</div>}
                            <button
                                type="button"
                                className="btn btn-primary w-100 d-flex align-items-center justify-content-center gap-2"
                                disabled={!matFile || !matTitle.trim() || matUploading}
                                onClick={() => void handleUploadMaterial()}
                            >
                                {matUploading ? <span className="spinner-border spinner-border-sm" role="status" /> : <Upload size={15} />}
                                {matUploading ? "Subiendo..." : "Subir material"}
                            </button>
                        </Card>
                    </div>

                    {/* Materials list */}
                    <div className="col-12 col-lg-8">
                        <Card className="border-0">
                            <div className="d-flex justify-content-between align-items-center mb-3">
                                <h2 className="h6 fw-semibold mb-0">Materiales cargados</h2>
                                <span className="badge text-bg-secondary">{course.materials.length} archivos</span>
                            </div>
                            {course.materials.length === 0 ? (
                                <div className="text-center py-5">
                                    <Package size={40} className="text-secondary mb-2" />
                                    <p className="text-secondary mb-1">Sin materiales de referencia.</p>
                                    <p className="text-secondary small">Material de referencia del curso (RAG: pendiente de implementar — todavía no se usa en la corrección con IA).</p>
                                </div>
                            ) : (
                                <div className="table-responsive">
                                    <table className="table align-middle mb-0">
                                        <thead>
                                            <tr>
                                                <th>Título</th>
                                                <th>Archivo</th>
                                                <th><span className="visually-hidden">Acciones</span></th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {course.materials.map((m) => (
                                                <tr key={m.id}>
                                                    <td className="fw-medium">{m.title}</td>
                                                    <td>
                                                        <a href={m.fileUrl} download className="text-secondary small text-decoration-none d-flex align-items-center gap-1">
                                                            <FileText size={13} />
                                                            {m.fileUrl.split("/").pop()}
                                                        </a>
                                                    </td>
                                                    <td className="text-end">
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm btn-outline-danger"
                                                            aria-label={`Eliminar ${m.title}`}
                                                            onClick={() => void handleDeleteMaterial(m.id)}
                                                        >
                                                            <Trash2 size={13} />
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </Card>
                    </div>
                </div>
            )}

            {tab === "notas" && (() => {
                if (gradesLoading) {
                    return <div className="d-flex justify-content-center py-5"><div className="spinner-border text-primary" role="status" /></div>;
                }
                if (!gradesData) return <p className="text-secondary">Sin datos de notas.</p>;

                const { assessments: cols, students: rows, assessmentAverages, overallAverage } = gradesData;
                const gradedRows = rows.filter((s) => s.average != null);
                const passedRows = gradedRows.filter((s) => s.average! >= 4);
                const passRate = gradedRows.length > 0 ? Math.round((passedRows.length / gradedRows.length) * 100) : null;

                function gradeColor(g: number) { return g >= 4 ? "text-success" : "text-danger"; }

                function renderGrade(entry: GradeEntry) {
                    if (entry == null) return <span className="text-secondary">—</span>;
                    if (entry.grade == null) return <span className="badge bg-secondary-subtle text-secondary fw-normal">Pend.</span>;
                    const color = gradeColor(entry.grade);
                    if (entry.status === "PUBLISHED") {
                        return <span className={`fw-bold ${color}`}>{entry.grade.toFixed(1)}</span>;
                    }
                    if (entry.status === "HUMAN_AUDITED") {
                        return <span className={color}>{entry.grade.toFixed(1)} <span className="badge bg-info-subtle text-info fw-normal grades-badge">A</span></span>;
                    }
                    return <span className="text-warning-emphasis">{entry.grade.toFixed(1)} <span className="badge bg-warning-subtle text-warning fw-normal grades-badge">IA</span></span>;
                }

                function exportGradesExcel() {
                    exportGradebookExcel({
                        courseName: course?.name ?? "Notas",
                        assessments: cols,
                        students: rows,
                        assessmentAverages,
                        overallAverage,
                    });
                }

                return (
                    <div>
                        {/* Stats */}
                        <div className="row g-3 mb-4">
                            <div className="col-6 col-md-3">
                                <Card className="border-0 text-center">
                                    <div className="small text-secondary mb-1">Promedio del curso</div>
                                    <div className={`h3 fw-bold mb-0 ${overallAverage != null ? gradeColor(overallAverage) : ""}`}>
                                        {overallAverage != null ? overallAverage.toFixed(1) : "—"}
                                    </div>
                                </Card>
                            </div>
                            <div className="col-6 col-md-3">
                                <Card className="border-0 text-center">
                                    <div className="small text-secondary mb-1">Tasa de aprobación</div>
                                    <div className={`h3 fw-bold mb-0 ${passRate != null ? (passRate >= 60 ? "text-success" : "text-danger") : ""}`}>
                                        {passRate != null ? `${passRate}%` : "—"}
                                    </div>
                                </Card>
                            </div>
                            <div className="col-6 col-md-3">
                                <Card className="border-0 text-center">
                                    <div className="small text-secondary mb-1">Alumnos con nota</div>
                                    <div className="h3 fw-bold mb-0">{gradedRows.length}<span className="text-secondary fs-6">/{rows.length}</span></div>
                                </Card>
                            </div>
                            <div className="col-6 col-md-3">
                                <Card className="border-0 text-center">
                                    <div className="small text-secondary mb-1">Evaluaciones</div>
                                    <div className="h3 fw-bold mb-0">{cols.length}</div>
                                </Card>
                            </div>
                        </div>

                        {/* Consolidated table */}
                        <Card className="border-0">
                            <div className="d-flex justify-content-end mb-3">
                                <button
                                    type="button"
                                    className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-2"
                                    onClick={exportGradesExcel}
                                >
                                    <Download size={14} /> Exportar Excel
                                </button>
                            </div>
                            <div className="table-responsive">
                                <table className="table table-hover align-middle mb-0">
                                    <thead>
                                        <tr>
                                            <th className="grades-name-col">Alumno</th>
                                            {cols.map((c) => (
                                                <th key={c.id} className="text-center text-nowrap grades-eval-col">{c.title}</th>
                                            ))}
                                            <th className="text-center text-nowrap">Promedio</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {rows.map((s) => (
                                            <tr key={s.id}>
                                                <td className="fw-medium grades-name-col">{s.name}</td>
                                                {cols.map((c) => (
                                                    <td key={c.id} className="text-center">
                                                        {renderGrade(s.grades[c.id] ?? null)}
                                                    </td>
                                                ))}
                                                <td className="text-center fw-bold">
                                                    {s.average != null
                                                        ? <span className={gradeColor(s.average)}>{s.average.toFixed(1)}</span>
                                                        : <span className="text-secondary">—</span>}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot className="table-light">
                                        <tr>
                                            <td className="fw-semibold text-secondary small">Promedio</td>
                                            {cols.map((c) => {
                                                const avg = assessmentAverages[c.id];
                                                return (
                                                    <td key={c.id} className="text-center fw-semibold">
                                                        {avg != null
                                                            ? <span className={gradeColor(avg)}>{avg.toFixed(1)}</span>
                                                            : <span className="text-secondary">—</span>}
                                                    </td>
                                                );
                                            })}
                                            <td className="text-center fw-bold">
                                                {overallAverage != null
                                                    ? <span className={gradeColor(overallAverage)}>{overallAverage.toFixed(1)}</span>
                                                    : <span className="text-secondary">—</span>}
                                            </td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                            <div className="mt-3 d-flex gap-3 small text-secondary">
                                <span><span className="badge bg-warning-subtle text-warning me-1">IA</span> Calificado por IA (no auditado)</span>
                                <span><span className="badge bg-info-subtle text-info me-1">A</span> Auditado (no publicado)</span>
                                <span><strong className="text-success">X.X</strong> Publicado y definitivo</span>
                            </div>
                        </Card>
                    </div>
                );
            })()}

            {/* Import modal */}
            <Modal
                isOpen={importOpen}
                onClose={closeImport}
                title="Importar alumnos"
                footer={
                    pendingStudents.length > 0 ? (
                        <div className="d-flex gap-2 ms-auto">
                            <Button variant="secondary" size="sm" onClick={() => setPendingStudents([])}>
                                <X size={14} /> Cancelar
                            </Button>
                            <Button size="sm" isLoading={importing} onClick={() => void handleImport()}>
                                Inscribir {pendingStudents.length} alumno{pendingStudents.length !== 1 ? "s" : ""}
                            </Button>
                        </div>
                    ) : undefined
                }
            >
                {importResult ? (
                    <div className="text-center py-4">
                        <CheckCircle size={48} className="text-success mb-3" />
                        <h3 className="h5 fw-semibold mb-1">Importación completada</h3>
                        <p className="text-secondary mb-3">
                            {importResult.newEnrollments} alumno{importResult.newEnrollments !== 1 ? "s" : ""} inscrito{importResult.newEnrollments !== 1 ? "s" : ""}
                            {importResult.newUsers > 0 && `, ${importResult.newUsers} cuenta${importResult.newUsers !== 1 ? "s" : ""} nueva${importResult.newUsers !== 1 ? "s" : ""} creada${importResult.newUsers !== 1 ? "s" : ""}`}
                            {importResult.alreadyEnrolled > 0 && `, ${importResult.alreadyEnrolled} ya estaba${importResult.alreadyEnrolled !== 1 ? "n" : ""} inscritos`}.
                        </p>
                        {importResult.errors.length > 0 && (
                            <div className="alert alert-warning text-start small py-2">
                                <div className="fw-semibold mb-1">
                                    {importResult.errors.length} fila{importResult.errors.length !== 1 ? "s" : ""} sin importar:
                                </div>
                                <ul className="mb-0 ps-3">
                                    {importResult.errors.map((e, i) => (
                                        <li key={i}>{e.record}: {e.error}</li>
                                    ))}
                                </ul>
                            </div>
                        )}
                        <Button variant="secondary" size="sm" onClick={closeImport}>Cerrar</Button>
                    </div>
                ) : pendingStudents.length > 0 ? (
                    <div>
                        <p className="text-secondary mb-3 small">
                            Se encontraron <strong>{pendingStudents.length} alumnos</strong>. Revisa la lista antes de confirmar la inscripción.
                        </p>
                        <div className="import-preview-scroll">
                            <table className="table table-sm align-middle mb-0">
                                <thead className="sticky-top bg-body">
                                    <tr>
                                        <th>#</th>
                                        <th>Nombre</th>
                                        <th>Correo</th>
                                        <th>RUT</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {pendingStudents.map((s, i) => (
                                        <tr key={i}>
                                            <td className="text-secondary">{i + 1}</td>
                                            <td>{s.nombre}</td>
                                            <td className="small">
                                                {s.email
                                                    ? s.email
                                                    : <span className="text-warning-emphasis">se generará desde el RUT</span>}
                                            </td>
                                            <td className="font-monospace small text-secondary">{s.rut || "—"}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ) : (
                    <div>
                        <p className="text-secondary small mb-3">
                            Sube un archivo <strong>.csv</strong> o <strong>.xlsx</strong> con columnas <code>Nombre</code>, <code>Correo</code> y <code>RUT</code>.
                            El correo es el del alumno; si la columna no viene, se genera uno desde el RUT (<code>&lt;rut&gt;@alumnos.examai.cl</code>),
                            que sirve para identificarlo pero no para contactarlo.
                            Los alumnos se crearán si no existen y se inscribirán en el curso.
                        </p>

                        {parseError && (
                            <div className="alert alert-danger d-flex align-items-center gap-2 py-2 mb-3">
                                <X size={16} /> {parseError}
                            </div>
                        )}

                        <div
                            className={`import-drop-zone border rounded-3 text-center py-5 px-3 ${dragOver ? "border-primary bg-primary-subtle" : ""}`}
                            onClick={() => fileInputRef.current?.click()}
                            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                            onDragLeave={() => setDragOver(false)}
                            onDrop={(e) => handleDrop(e)}
                        >
                            <Upload size={32} className="text-secondary mb-2" />
                            <p className="fw-medium mb-1">Arrastra tu archivo aquí</p>
                            <p className="text-secondary small mb-0">o haz clic para seleccionar (.csv, .xlsx)</p>
                        </div>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".csv,.xlsx,.xls"
                            className="d-none"
                            aria-label="Seleccionar archivo de alumnos (CSV o XLSX)"
                            onChange={handleFileInput}
                        />
                    </div>
                )}
            </Modal>
        </div>
    );
}
