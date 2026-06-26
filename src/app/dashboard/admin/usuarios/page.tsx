"use client";
import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2, Search, ChevronLeft, Infinity } from "lucide-react";
import Link from "next/link";

type Role = "STUDENT" | "PROFESSOR" | "ADMIN";

type User = {
    id: string;
    name: string;
    email: string;
    role: Role;
    createdAt: string;
    correctionLimit: number | null;
    _count: { courses: number; submissions: number };
};

type FormState = {
    name: string;
    email: string;
    password: string;
    role: Role;
    correctionLimit: string;
};

const ROLE_LABELS: Record<Role, string> = {
    STUDENT: "Estudiante",
    PROFESSOR: "Profesor",
    ADMIN: "Admin",
};

const ROLE_BADGE: Record<Role, string> = {
    STUDENT: "bg-info-subtle text-info",
    PROFESSOR: "bg-primary-subtle text-primary",
    ADMIN: "bg-danger-subtle text-danger",
};

const EMPTY_FORM: FormState = { name: "", email: "", password: "", role: "PROFESSOR", correctionLimit: "" };

export default function UsuariosPage() {
    const [users, setUsers] = useState<User[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [roleFilter, setRoleFilter] = useState<Role | "ALL">("ALL");

    const [modal, setModal] = useState<{ open: boolean; mode: "create" | "edit"; user: User | null }>({
        open: false, mode: "create", user: null,
    });
    const [form, setForm] = useState<FormState>(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
    const [deleting, setDeleting] = useState(false);

    async function loadUsers() {
        setLoading(true);
        const res = await fetch("/api/admin/users");
        const data = await res.json() as { success: boolean; users: User[] };
        if (data.success) setUsers(data.users);
        setLoading(false);
    }

    useEffect(() => { void loadUsers(); }, []);

    function openCreate() {
        setForm(EMPTY_FORM);
        setError("");
        setModal({ open: true, mode: "create", user: null });
    }

    function openEdit(u: User) {
        setForm({
            name: u.name,
            email: u.email,
            password: "",
            role: u.role,
            correctionLimit: u.correctionLimit?.toString() ?? "",
        });
        setError("");
        setModal({ open: true, mode: "edit", user: u });
    }

    function closeModal() {
        setModal({ open: false, mode: "create", user: null });
        setError("");
    }

    async function handleSave() {
        if (!form.name.trim() || !form.email.trim()) {
            setError("Nombre y email son requeridos");
            return;
        }
        setSaving(true);
        setError("");

        const body: Record<string, unknown> = {
            name: form.name.trim(),
            email: form.email.trim(),
            role: form.role,
            correctionLimit: form.correctionLimit === "" ? null : parseInt(form.correctionLimit, 10),
        };
        if (form.password.trim()) body.password = form.password.trim();

        let res: Response;
        if (modal.mode === "create") {
            res = await fetch("/api/admin/users", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
        } else {
            res = await fetch(`/api/admin/users/${modal.user!.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
        }

        const data = await res.json() as { success?: boolean; error?: string };
        if (!res.ok || !data.success) {
            setError(data.error ?? "Error al guardar");
        } else {
            closeModal();
            void loadUsers();
        }
        setSaving(false);
    }

    async function handleDelete() {
        if (!deleteTarget) return;
        setDeleting(true);
        const res = await fetch(`/api/admin/users/${deleteTarget.id}`, { method: "DELETE" });
        const data = await res.json() as { success?: boolean; error?: string };
        if (!res.ok || !data.success) {
            alert(data.error ?? "Error al eliminar");
        } else {
            setDeleteTarget(null);
            void loadUsers();
        }
        setDeleting(false);
    }

    const filtered = users.filter((u) => {
        const matchRole = roleFilter === "ALL" || u.role === roleFilter;
        const q = search.toLowerCase();
        const matchSearch = !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
        return matchRole && matchSearch;
    });

    return (
        <div className="container-fluid px-0">
            {/* Header */}
            <div className="d-flex align-items-center gap-3 mb-4">
                <Link href="/dashboard/admin" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1">
                    <ChevronLeft size={14} /> Admin
                </Link>
                <div className="flex-grow-1">
                    <h1 className="h2 fw-bold mb-0">Gestión de Usuarios</h1>
                </div>
                <button type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={openCreate}>
                    <Plus size={16} /> Nuevo usuario
                </button>
            </div>

            {/* Filters */}
            <div className="d-flex flex-wrap gap-2 mb-3">
                <div className="input-group" style={{ maxWidth: 280 }}>
                    <span className="input-group-text bg-white"><Search size={14} /></span>
                    <input
                        type="text"
                        className="form-control"
                        placeholder="Buscar por nombre o email..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                </div>
                <div className="d-flex gap-1">
                    {(["ALL", "PROFESSOR", "STUDENT", "ADMIN"] as const).map((r) => (
                        <button
                            key={r}
                            type="button"
                            onClick={() => setRoleFilter(r)}
                            className={`btn btn-sm ${roleFilter === r ? "btn-primary" : "btn-outline-secondary"}`}
                        >
                            {r === "ALL" ? "Todos" : ROLE_LABELS[r]}
                            <span className="badge ms-1 text-bg-light text-dark">
                                {r === "ALL" ? users.length : users.filter((u) => u.role === r).length}
                            </span>
                        </button>
                    ))}
                </div>
            </div>

            {/* Table */}
            <div className="card app-card border-0">
                <div className="card-body p-0">
                    {loading ? (
                        <div className="text-center py-5 text-secondary">
                            <div className="spinner-border spinner-border-sm me-2" />
                            Cargando usuarios...
                        </div>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0">
                                <thead>
                                    <tr>
                                        <th>Nombre</th>
                                        <th>Email</th>
                                        <th>Rol</th>
                                        <th>Límite correc.</th>
                                        <th>Info</th>
                                        <th>Creado</th>
                                        <th className="text-end">Acciones</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filtered.length === 0 && (
                                        <tr>
                                            <td colSpan={7} className="text-center text-secondary py-4">
                                                No se encontraron usuarios.
                                            </td>
                                        </tr>
                                    )}
                                    {filtered.map((u) => (
                                        <tr key={u.id}>
                                            <td className="fw-medium">{u.name}</td>
                                            <td className="text-secondary small">{u.email}</td>
                                            <td>
                                                <span className={`app-soft-badge ${ROLE_BADGE[u.role]}`}>
                                                    {ROLE_LABELS[u.role]}
                                                </span>
                                            </td>
                                            <td>
                                                {u.correctionLimit === null ? (
                                                    <span className="text-secondary d-flex align-items-center gap-1" style={{ fontSize: "0.8rem" }}>
                                                        <Infinity size={13} /> Sin límite
                                                    </span>
                                                ) : (
                                                    <span className="fw-medium">{u.correctionLimit}</span>
                                                )}
                                            </td>
                                            <td className="text-secondary small">
                                                {u.role === "PROFESSOR" && `${u._count.courses} cursos`}
                                                {u.role === "STUDENT" && `${u._count.submissions} entregas`}
                                            </td>
                                            <td className="text-secondary small text-nowrap">
                                                {new Date(u.createdAt).toLocaleDateString("es-CL")}
                                            </td>
                                            <td className="text-end">
                                                <div className="d-flex gap-1 justify-content-end">
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-secondary btn-sm"
                                                        onClick={() => openEdit(u)}
                                                        title="Editar"
                                                    >
                                                        <Pencil size={13} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-danger btn-sm"
                                                        onClick={() => setDeleteTarget(u)}
                                                        title="Eliminar"
                                                    >
                                                        <Trash2 size={13} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {/* Create / Edit Modal */}
            {modal.open && (
                <>
                    <div className="modal fade show d-block" tabIndex={-1} role="dialog">
                        <div className="modal-dialog modal-dialog-centered">
                            <div className="modal-content border-0 app-card">
                                <div className="modal-header border-0 pb-0">
                                    <h2 className="modal-title fs-5 fw-bold">
                                        {modal.mode === "create" ? "Nuevo usuario" : "Editar usuario"}
                                    </h2>
                                    <button type="button" className="btn-close" onClick={closeModal} />
                                </div>
                                <div className="modal-body">
                                    {error && (
                                        <div className="alert alert-danger py-2 mb-3">{error}</div>
                                    )}
                                    <div className="mb-3">
                                        <label className="form-label fw-medium">Nombre completo *</label>
                                        <input
                                            autoFocus
                                            type="text"
                                            className="form-control"
                                            value={form.name}
                                            onChange={(e) => setForm({ ...form, name: e.target.value })}
                                        />
                                    </div>
                                    <div className="mb-3">
                                        <label className="form-label fw-medium">Email *</label>
                                        <input
                                            type="email"
                                            className="form-control"
                                            value={form.email}
                                            onChange={(e) => setForm({ ...form, email: e.target.value })}
                                        />
                                    </div>
                                    <div className="mb-3">
                                        <label className="form-label fw-medium">
                                            Contraseña {modal.mode === "edit" && <span className="text-secondary fw-normal">(vacío = sin cambio)</span>}
                                        </label>
                                        <input
                                            type="password"
                                            className="form-control"
                                            placeholder={modal.mode === "edit" ? "••••••••" : "demo1234"}
                                            value={form.password}
                                            onChange={(e) => setForm({ ...form, password: e.target.value })}
                                        />
                                    </div>
                                    <div className="row g-3">
                                        <div className="col-6">
                                            <label className="form-label fw-medium">Rol *</label>
                                            <select
                                                className="form-select"
                                                value={form.role}
                                                onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
                                            >
                                                <option value="STUDENT">Estudiante</option>
                                                <option value="PROFESSOR">Profesor</option>
                                                <option value="ADMIN">Admin</option>
                                            </select>
                                        </div>
                                        {form.role === "PROFESSOR" && (
                                            <div className="col-6">
                                                <label className="form-label fw-medium">
                                                    Límite correc. IA
                                                    <span className="text-secondary fw-normal ms-1">(vacío = ∞)</span>
                                                </label>
                                                <input
                                                    type="number"
                                                    min={0}
                                                    className="form-control"
                                                    placeholder="Sin límite"
                                                    value={form.correctionLimit}
                                                    onChange={(e) => setForm({ ...form, correctionLimit: e.target.value })}
                                                />
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <div className="modal-footer border-0 pt-0">
                                    <button type="button" className="btn btn-outline-secondary" onClick={closeModal}>
                                        Cancelar
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-primary d-flex align-items-center gap-2"
                                        onClick={() => void handleSave()}
                                        disabled={saving}
                                    >
                                        {saving && <span className="spinner-border spinner-border-sm" />}
                                        {modal.mode === "create" ? "Crear usuario" : "Guardar cambios"}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="modal-backdrop fade show" onClick={closeModal} />
                </>
            )}

            {/* Delete confirmation modal */}
            {deleteTarget && (
                <>
                    <div className="modal fade show d-block" tabIndex={-1} role="dialog">
                        <div className="modal-dialog modal-dialog-centered modal-sm">
                            <div className="modal-content border-0 app-card">
                                <div className="modal-body text-center py-4">
                                    <Trash2 size={32} className="text-danger mb-3" />
                                    <p className="fw-medium mb-1">¿Eliminar usuario?</p>
                                    <p className="text-secondary small mb-0">
                                        <strong>{deleteTarget.name}</strong> y todos sus datos serán eliminados.
                                        Esta acción no se puede deshacer.
                                    </p>
                                </div>
                                <div className="modal-footer border-0 pt-0 justify-content-center gap-2">
                                    <button
                                        type="button"
                                        className="btn btn-outline-secondary btn-sm"
                                        onClick={() => setDeleteTarget(null)}
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-danger btn-sm d-flex align-items-center gap-2"
                                        onClick={() => void handleDelete()}
                                        disabled={deleting}
                                    >
                                        {deleting && <span className="spinner-border spinner-border-sm" />}
                                        Eliminar
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="modal-backdrop fade show" onClick={() => setDeleteTarget(null)} />
                </>
            )}
        </div>
    );
}
