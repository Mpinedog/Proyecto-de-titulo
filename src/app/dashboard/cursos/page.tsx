"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, FileText, Users, Plus, Pencil, Trash2 } from "lucide-react";
import { Card, Button, Modal } from "@/components/common";

type Course = {
    id: string;
    name: string;
    createdAt: string;
    _count: {
        evaluations: number;
        records: number;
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

    useEffect(() => { void loadCourses(); }, []);

    async function loadCourses() {
        setLoading(true);
        const res = await fetch("/api/courses");
        const data = await res.json();
        if (data.success) setCourses(data.courses as Course[]);
        setLoading(false);
    }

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
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 mb-4">
                <div>
                    <h1 className="h2 fw-bold mb-1">Cursos</h1>
                    <p className="text-secondary mb-0">Gestiona los cursos y accede a sus evaluaciones.</p>
                </div>
                <Button type="button" onClick={openCreate} icon={<Plus size={16} />}>
                    Nuevo curso
                </Button>
            </div>

            {loading ? (
                <div className="d-flex justify-content-center py-5">
                    <div className="spinner-border text-primary" role="status">
                        <span className="visually-hidden">Cargando…</span>
                    </div>
                </div>
            ) : courses.length === 0 ? (
                <Card className="border-0" hover={false}>
                    <p className="text-secondary text-center mb-0">
                        No hay cursos registrados. Crea el primero con el botón &ldquo;Nuevo curso&rdquo;.
                    </p>
                </Card>
            ) : (
                <div className="row g-3">
                    {courses.map((course) => (
                        <div key={course.id} className="col-12 col-md-6 col-xl-4">
                            <Card className="border-0">
                                <div className="d-flex align-items-start gap-3">
                                    <div className="p-2 rounded-3 bg-primary-subtle text-primary flex-shrink-0 mt-1">
                                        <BookOpen size={20} />
                                    </div>

                                    <div className="flex-grow-1 overflow-hidden">
                                        <Link
                                            href={`/dashboard/cursos/${course.id}`}
                                            className="text-decoration-none"
                                        >
                                            <h3 className="h5 fw-semibold mb-1 text-body text-truncate">
                                                {course.name}
                                            </h3>
                                        </Link>
                                        <div className="d-flex gap-3 text-secondary small">
                                            <span>
                                                <FileText size={13} className="me-1" />
                                                {course._count.evaluations} evaluaciones
                                            </span>
                                            <span>
                                                <Users size={13} className="me-1" />
                                                {course._count.records} registros
                                            </span>
                                        </div>
                                    </div>

                                    <div className="d-flex gap-1 flex-shrink-0">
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
