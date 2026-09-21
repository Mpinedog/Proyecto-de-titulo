"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, FileText, Users, Plus, Pencil, Trash2 } from "lucide-react";
import { Card, Button, Modal, PageHeader, EmptyState } from "@/components/common";

type Course = {
    id: string;
    name: string;
    code?: string | null;
    semester?: string | null;
    createdAt: string;
    // Ojo: son los nombres que devuelve /api/courses (modelos Assessment y
    // Enrollment), no "evaluations"/"records".
    _count: {
        assessments: number;
        enrollments: number;
    };
};

export default function CursosPage() {
    const [courses, setCourses] = useState<Course[]>([]);
    const [loading, setLoading] = useState(true);

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingCourse, setEditingCourse] = useState<Course | null>(null);
    const [courseName, setCourseName] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const [isDeleting, setIsDeleting] = useState<string | null>(null);

    async function loadCourses() {
        setLoading(true);
        const res = await fetch("/api/courses");
        const data = await res.json();
        if (data.success) setCourses(data.courses as Course[]);
        setLoading(false);
    }

    // 21-sep-2026: reordenado para que loadCourses quede declarada antes de
    // este efecto (eslint react-hooks/immutability — "accessed before
    // declared"), y se difiere la invocación a un microtask para que
    // setLoading(true) no corra sincrónicamente dentro del efecto (mismo
    // motivo que en admin/usuarios/page.tsx).
    useEffect(() => { void Promise.resolve().then(loadCourses); }, []);

    function openCreate() {
        setEditingCourse(null);
        setCourseName("");
        setIsModalOpen(true);
    }

    function openEdit(course: Course, e: React.MouseEvent) {
        e.preventDefault();
        e.stopPropagation();
        setEditingCourse(course);
        setCourseName(course.name);
        setIsModalOpen(true);
    }

    function closeModal() {
        setIsModalOpen(false);
        setCourseName("");
        setEditingCourse(null);
    }

    async function saveCourse() {
        const name = courseName.trim();
        if (!name) return;

        setIsSaving(true);

        const url = editingCourse ? `/api/courses/${editingCourse.id}` : "/api/courses";
        const method = editingCourse ? "PUT" : "POST";

        const res = await fetch(url, {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
        });

        const data = await res.json();

        if (!data.success) {
            alert(data.error ?? "No se pudo guardar el curso.");
        } else {
            closeModal();
            await loadCourses();
        }

        setIsSaving(false);
    }

    async function deleteCourse(course: Course, e: React.MouseEvent) {
        e.preventDefault();
        e.stopPropagation();

        const confirmed = window.confirm(
            `¿Eliminar el curso "${course.name}"?\nSe eliminarán también todas sus evaluaciones y registros asociados.`,
        );
        if (!confirmed) return;

        setIsDeleting(course.id);

        const res = await fetch(`/api/courses/${course.id}`, { method: "DELETE" });
        const data = await res.json();

        if (!data.success) {
            alert(data.error ?? "No se pudo eliminar el curso.");
        } else {
            await loadCourses();
        }

        setIsDeleting(null);
    }

    return (
        <div className="container-fluid px-0">
            <PageHeader
                eyebrow="Gestión académica"
                title="Cursos"
                subtitle="Administra tus cursos y accede a sus evaluaciones."
                actions={
                    <Button type="button" size="sm" onClick={openCreate} icon={<Plus size={15} />}>
                        Nuevo curso
                    </Button>
                }
            />

            {loading ? (
                <div className="d-flex justify-content-center py-5">
                    <div className="spinner-border text-primary" role="status">
                        <span className="visually-hidden">Cargando…</span>
                    </div>
                </div>
            ) : courses.length === 0 ? (
                <div className="app-panel">
                    <EmptyState
                        icon={<BookOpen size={22} />}
                        title="No hay cursos registrados"
                        description="Crea tu primer curso para matricular estudiantes y empezar a corregir evaluaciones."
                        action={
                            <Button type="button" size="sm" onClick={openCreate} icon={<Plus size={15} />}>
                                Nuevo curso
                            </Button>
                        }
                    />
                </div>
            ) : (
                <div className="row g-3">
                    {courses.map((course) => (
                        <div key={course.id} className="col-12 col-md-6 col-xl-4">
                            <Card className="border-0 app-card-link">
                                <div className="d-flex align-items-start gap-3">
                                    <span className="app-metric-icon flex-shrink-0">
                                        <BookOpen size={18} />
                                    </span>

                                    <div className="flex-grow-1 overflow-hidden">
                                        <Link
                                            href={`/dashboard/cursos/${course.id}`}
                                            className="text-decoration-none stretched-link"
                                        >
                                            <h3 className="h6 fw-semibold mb-1 text-dark text-truncate">
                                                {course.name}
                                            </h3>
                                        </Link>
                                        <p className="small text-secondary font-monospace mb-2 text-truncate">
                                            {course.code ?? "—"}
                                            {course.semester ? ` · ${course.semester}` : ""}
                                        </p>
                                        <div className="d-flex gap-3 text-secondary small">
                                            <span className="d-inline-flex align-items-center gap-1">
                                                <FileText size={13} />
                                                <strong className="text-dark app-num">{course._count.assessments}</strong> evaluaciones
                                            </span>
                                            <span className="d-inline-flex align-items-center gap-1">
                                                <Users size={13} />
                                                <strong className="text-dark app-num">{course._count.enrollments}</strong> estudiantes
                                            </span>
                                        </div>
                                    </div>

                                    {/* position-relative deja estos botones por
                                        encima del stretched-link de la tarjeta */}
                                    <div className="d-flex gap-1 flex-shrink-0 position-relative">
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-outline-secondary"
                                            onClick={(e) => openEdit(course, e)}
                                            title="Editar curso"
                                            aria-label={`Editar ${course.name}`}
                                        >
                                            <Pencil size={14} />
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-outline-danger"
                                            onClick={(e) => void deleteCourse(course, e)}
                                            disabled={isDeleting === course.id}
                                            title="Eliminar curso"
                                            aria-label={`Eliminar ${course.name}`}
                                        >
                                            {isDeleting === course.id ? (
                                                <span
                                                    className="spinner-border spinner-border-sm"
                                                    role="status"
                                                    aria-hidden="true"
                                                />
                                            ) : (
                                                <Trash2 size={14} />
                                            )}
                                        </button>
                                    </div>
                                </div>
                            </Card>
                        </div>
                    ))}
                </div>
            )}

            <Modal
                isOpen={isModalOpen}
                onClose={closeModal}
                title={editingCourse ? "Editar curso" : "Nuevo curso"}
                footer={
                    <>
                        <Button type="button" variant="secondary" onClick={closeModal}>
                            Cancelar
                        </Button>
                        <Button
                            type="button"
                            onClick={() => void saveCourse()}
                            isLoading={isSaving}
                            disabled={!courseName.trim()}
                        >
                            {editingCourse ? "Guardar cambios" : "Crear curso"}
                        </Button>
                    </>
                }
            >
                <div>
                    <label className="form-label fw-medium" htmlFor="course-name-input">
                        Nombre del curso
                    </label>
                    <input
                        id="course-name-input"
                        className="form-control"
                        placeholder="Ej: Filosofía I"
                        value={courseName}
                        onChange={(e) => setCourseName(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && courseName.trim()) void saveCourse();
                        }}
                        autoFocus
                    />
                </div>
            </Modal>
        </div>
    );
}
