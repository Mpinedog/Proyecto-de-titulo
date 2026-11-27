"use client";
import { useEffect, useState } from "react";
import { Pencil, Trash2, Search, Infinity, UserPlus, Copy, Check, Mail, RefreshCw, Ban, Eye } from "lucide-react";
import { AdminTabs } from "../AdminTabs";
import { DEFAULT_MAX_TOKENS } from "@/lib/models";
import { displayStudentEmail } from "@/lib/studentIdentity";

// 11-oct-2026: la app solo es accesible por invitación. El ADMIN ya no crea
// cuentas con contraseña por defecto: invita (correo + rol), copia el link y se
// lo manda a la persona, que elige su contraseña al aceptar
// (/invitacion/[token], ver src/lib/invitations.ts). Los alumnos no tienen
// acceso: existen solo como registros que matricula el profesor.

type Role = "STUDENT" | "PROFESSOR" | "ADMIN";
type InviteRole = "PROFESSOR" | "ADMIN";
type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

type User = {
    id: string;
    name: string;
    email: string;
    role: Role;
    createdAt: string;
    correctionLimit: number | null;
    maxTokensPerCorrection: number | null;
    _count: { courses: number; submissions: number };
};

type Invitation = {
    id: string;
    email: string;
    name: string | null;
    role: InviteRole;
    createdAt: string;
    expiresAt: string;
    status: InvitationStatus;
    invitedBy: { name: string } | null;
};

type FormState = {
    name: string;
    email: string;
    password: string;
    role: Role;
    correctionLimit: string;
    maxTokensPerCorrection: string;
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

const STATUS_LABELS: Record<InvitationStatus, string> = {
    pending: "Pendiente",
    accepted: "Aceptada",
    revoked: "Anulada",
    expired: "Vencida",
};

const STATUS_BADGE: Record<InvitationStatus, string> = {
    pending: "bg-warning-subtle text-warning-emphasis",
    accepted: "bg-success-subtle text-success",
    revoked: "bg-secondary-subtle text-secondary",
    expired: "bg-secondary-subtle text-secondary",
};

const EMPTY_FORM: FormState = { name: "", email: "", password: "", role: "PROFESSOR", correctionLimit: "", maxTokensPerCorrection: "" };

function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" });
}

function mailtoFor(email: string, name: string | null, link: string, expiresAt: string): string {
    const subject = "Invitación a Mateo";
    const body = [
        `Hola${name ? ` ${name.split(" ")[0]}` : ""}:`,
        "",
        "Te invito a Mateo, la plataforma de corrección de exámenes asistida por IA.",
        `Para crear tu cuenta, entra a este link (vence el ${formatDate(expiresAt)}):`,
        "",
        link,
        "",
        "Saludos.",
    ].join("\n");
    return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export default function UsuariosPage() {
    const [users, setUsers] = useState<User[]>([]);
    const [invitations, setInvitations] = useState<Invitation[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [roleFilter, setRoleFilter] = useState<Role | "ALL">("ALL");
    const [showClosedInvites, setShowClosedInvites] = useState(false);

    const [editUser, setEditUser] = useState<User | null>(null);
    const [form, setForm] = useState<FormState>(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
    const [deleting, setDeleting] = useState(false);

    // Invitar: formulario y, una vez creada, el link para copiar.
    const [inviteOpen, setInviteOpen] = useState(false);
    const [inviteForm, setInviteForm] = useState<{ email: string; name: string; role: InviteRole }>({ email: "", name: "", role: "PROFESSOR" });
    const [inviteError, setInviteError] = useState("");
    const [inviting, setInviting] = useState(false);
    const [inviteLink, setInviteLink] = useState<{ email: string; name: string | null; link: string; expiresAt: string } | null>(null);
    const [copied, setCopied] = useState(false);
    const [busyInvitation, setBusyInvitation] = useState<string | null>(null);

    async function loadUsers() {
        setLoading(true);
        const [usersRes, invitationsRes] = await Promise.all([fetch("/api/admin/users"), fetch("/api/admin/invitations")]);
        const usersData = await usersRes.json().catch(() => null) as { success: boolean; users: User[] } | null;
        // Si la lista de invitaciones falla (p. ej. la migración aún no se
        // aplicó), la tabla de usuarios se muestra igual.
        const invitationsData = await invitationsRes.json().catch(() => null) as { success: boolean; invitations: Invitation[] } | null;
        if (usersData?.success) setUsers(usersData.users);
        if (invitationsData?.success) setInvitations(invitationsData.invitations);
        setLoading(false);
    }

    // 21-sep-2026: se difiere la invocación a un microtask (en vez de
    // `void loadUsers()` directo) para que el primer setState de loadUsers
    // (setLoading(true)) no corra sincrónicamente dentro del efecto —
    // eslint react-hooks/set-state-in-effect. Mismo patrón que recomienda
    // React para fetch-on-mount, sin cambiar el comportamiento observable.
    useEffect(() => { void Promise.resolve().then(loadUsers); }, []);

    function openInvite() {
        setInviteForm({ email: "", name: "", role: "PROFESSOR" });
        setInviteError("");
        setInviteLink(null);
        setCopied(false);
        setInviteOpen(true);
    }

    function closeInvite() {
        setInviteOpen(false);
        setInviteLink(null);
    }

    async function handleInvite() {
        if (!inviteForm.email.trim()) {
            setInviteError("El correo es obligatorio.");
            return;
        }
        setInviting(true);
        setInviteError("");
        const res = await fetch("/api/admin/invitations", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(inviteForm),
        });
        const data = await res.json() as {
            success?: boolean; error?: string; link?: string;
            invitation?: { email: string; name: string | null; expiresAt: string };
        };
        setInviting(false);
        if (!res.ok || !data.success || !data.link || !data.invitation) {
            setInviteError(data.error ?? "No se pudo crear la invitación.");
            return;
        }
        setInviteLink({ ...data.invitation, link: data.link });
        setCopied(false);
        void loadUsers();
    }

    async function regenerate(inv: Invitation) {
        setBusyInvitation(inv.id);
        const res = await fetch(`/api/admin/invitations/${inv.id}`, { method: "POST" });
        const data = await res.json() as { success?: boolean; error?: string; link?: string; expiresAt?: string };
        setBusyInvitation(null);
        if (!res.ok || !data.success || !data.link || !data.expiresAt) {
            alert(data.error ?? "No se pudo generar un link nuevo.");
            return;
        }
        setInviteLink({ email: inv.email, name: inv.name, link: data.link, expiresAt: data.expiresAt });
        setCopied(false);
        setInviteOpen(true);
        void loadUsers();
    }

    async function revoke(inv: Invitation) {
        if (!confirm(`¿Anular la invitación de ${inv.email}? El link deja de servir.`)) return;
        setBusyInvitation(inv.id);
        const res = await fetch(`/api/admin/invitations/${inv.id}`, { method: "DELETE" });
        const data = await res.json() as { success?: boolean; error?: string };
        setBusyInvitation(null);
        if (!res.ok || !data.success) alert(data.error ?? "No se pudo anular la invitación.");
        void loadUsers();
    }

    async function copyLink() {
        if (!inviteLink) return;
        try {
            await navigator.clipboard.writeText(inviteLink.link);
            setCopied(true);
        } catch {
            setCopied(false);
            alert("No se pudo copiar automáticamente: selecciona el link y cópialo a mano.");
        }
    }

    // 26-nov-2026: ver la app como un profesor, en solo lectura (una hora).
    async function viewAs(u: User) {
        if (!window.confirm(`¿Ver Mateo como ${u.name}?\nVerás lo mismo que ve esta persona, en solo lectura: no podrás cambiar nada hasta volver a tu cuenta.`)) return;
        const res = await fetch("/api/admin/impersonation", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId: u.id }),
        });
        const data = await res.json().catch(() => null) as { success: boolean; error?: string; redirectTo?: string } | null;
        if (data?.success) window.location.assign(data.redirectTo ?? "/inicio");
        else alert(data?.error ?? "No se pudo ver la app como esta persona.");
    }

    function openEdit(u: User) {
        setForm({
            name: u.name,
            email: u.email,
            password: "",
            role: u.role,
            correctionLimit: u.correctionLimit?.toString() ?? "",
            maxTokensPerCorrection: u.maxTokensPerCorrection?.toString() ?? "",
        });
        setError("");
        setEditUser(u);
    }

    function closeEdit() {
        setEditUser(null);
        setError("");
    }

    async function handleSave() {
        if (!editUser) return;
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
            maxTokensPerCorrection: form.maxTokensPerCorrection === "" ? null : parseInt(form.maxTokensPerCorrection, 10),
        };
        if (form.password.trim()) body.password = form.password.trim();

        const res = await fetch(`/api/admin/users/${editUser.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        const data = await res.json() as { success?: boolean; error?: string };
        if (!res.ok || !data.success) {
            setError(data.error ?? "Error al guardar");
        } else {
            closeEdit();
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

    const visibleInvitations = invitations.filter((inv) => showClosedInvites || inv.status === "pending");
    const pendingCount = invitations.filter((inv) => inv.status === "pending").length;

    return (
        <div className="container-fluid px-0">
            {/* Header */}
            <div className="mb-3">
                <h1 className="h2 fw-bold mb-1">Panel de Administración</h1>
                <p className="text-secondary mb-0">
                    Acceso solo por invitación: profesores y administradores entran con la cuenta que crean al aceptar tu invitación.
                </p>
            </div>
            <AdminTabs active="usuarios" />
            <div className="d-flex align-items-center gap-3 mb-4">
                <div className="flex-grow-1">
                    <h2 className="h5 fw-semibold mb-0">Gestión de usuarios</h2>
                </div>
                <button type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={openInvite}>
                    <UserPlus size={16} /> Invitar persona
                </button>
            </div>

            {/* Invitaciones */}
            <div className="card app-card border-0 mb-4">
                <div className="card-body">
                    <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
                        <h3 className="h6 fw-semibold mb-0 flex-grow-1">
                            Invitaciones
                            {pendingCount > 0 && <span className="badge text-bg-warning ms-2">{pendingCount} pendiente{pendingCount === 1 ? "" : "s"}</span>}
                        </h3>
                        <div className="form-check form-switch mb-0">
                            <input
                                id="show-closed-invites"
                                className="form-check-input"
                                type="checkbox"
                                checked={showClosedInvites}
                                onChange={(e) => setShowClosedInvites(e.target.checked)}
                            />
                            <label className="form-check-label small text-secondary" htmlFor="show-closed-invites">
                                Mostrar aceptadas, vencidas y anuladas
                            </label>
                        </div>
                    </div>
                    {visibleInvitations.length === 0 ? (
                        <p className="text-secondary small mb-0">
                            {invitations.length === 0
                                ? "Todavía no has invitado a nadie. Usa \"Invitar persona\" para dar acceso a un profesor."
                                : "No hay invitaciones pendientes."}
                        </p>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-sm align-middle mb-0">
                                <thead>
                                    <tr>
                                        <th>Correo</th>
                                        <th>Rol</th>
                                        <th>Estado</th>
                                        <th>Vence</th>
                                        <th>Invitó</th>
                                        <th className="text-end">Acciones</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {visibleInvitations.map((inv) => (
                                        <tr key={inv.id}>
                                            <td>
                                                <div className="small fw-medium">{inv.email}</div>
                                                {inv.name && <div className="small text-secondary">{inv.name}</div>}
                                            </td>
                                            <td><span className={`app-soft-badge ${ROLE_BADGE[inv.role]}`}>{ROLE_LABELS[inv.role]}</span></td>
                                            <td><span className={`app-soft-badge ${STATUS_BADGE[inv.status]}`}>{STATUS_LABELS[inv.status]}</span></td>
                                            <td className="small text-secondary text-nowrap">{inv.status === "accepted" ? "—" : formatDate(inv.expiresAt)}</td>
                                            <td className="small text-secondary">{inv.invitedBy?.name ?? "—"}</td>
                                            <td className="text-end">
                                                {inv.status !== "accepted" && (
                                                    <div className="d-flex gap-1 justify-content-end">
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1"
                                                            onClick={() => void regenerate(inv)}
                                                            disabled={busyInvitation === inv.id}
                                                            title="Generar un link nuevo (el anterior deja de servir)"
                                                        >
                                                            <RefreshCw size={13} /> Nuevo link
                                                        </button>
                                                        {inv.status === "pending" && (
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-danger btn-sm"
                                                                onClick={() => void revoke(inv)}
                                                                disabled={busyInvitation === inv.id}
                                                                title="Anular invitación"
                                                            >
                                                                <Ban size={13} />
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {/* Filters */}
            <div className="d-flex flex-wrap gap-2 mb-3">
                <div className="input-group user-search-box">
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
            {roleFilter === "STUDENT" && (
                <p className="text-secondary small">
                    Los alumnos los matricula cada profesor en sus cursos. No tienen acceso a la plataforma: existen solo para registrar sus entregas y notas.
                </p>
            )}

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
                                            <td className="text-secondary small">
                                                {displayStudentEmail(u.email) || <span className="fst-italic">Sin correo</span>}
                                            </td>
                                            <td>
                                                <span className={`app-soft-badge ${ROLE_BADGE[u.role]}`}>
                                                    {ROLE_LABELS[u.role]}
                                                </span>
                                            </td>
                                            <td>
                                                {u.correctionLimit === null ? (
                                                    <span className="text-secondary d-flex align-items-center gap-1 user-no-limit">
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
                                                    {u.role === "PROFESSOR" && (
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-primary btn-sm"
                                                            onClick={() => void viewAs(u)}
                                                            title={`Ver la app como ${u.name} (solo lectura)`}
                                                            aria-label={`Ver la app como ${u.name}`}
                                                        >
                                                            <Eye size={13} />
                                                        </button>
                                                    )}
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

            {/* Invite modal: formulario y, después, el link para copiar */}
            {inviteOpen && (
                <>
                    <div className="modal fade show d-block" tabIndex={-1} role="dialog">
                        <div className="modal-dialog modal-dialog-centered">
                            <div className="modal-content border-0 app-card">
                                <div className="modal-header border-0 pb-0">
                                    <h2 className="modal-title fs-5 fw-bold">
                                        {inviteLink ? "Invitación lista" : "Invitar persona"}
                                    </h2>
                                    <button type="button" className="btn-close" onClick={closeInvite} aria-label="Cerrar" title="Cerrar" />
                                </div>
                                {inviteLink ? (
                                    <>
                                        <div className="modal-body">
                                            <p className="small mb-3">
                                                Mándale este link a <strong>{inviteLink.email}</strong>. Con él elige su contraseña y queda con la cuenta creada.
                                                Sirve una sola vez y vence el {formatDate(inviteLink.expiresAt)}.
                                            </p>
                                            <div className="input-group mb-2">
                                                <input
                                                    type="text"
                                                    className="form-control form-control-sm font-monospace"
                                                    value={inviteLink.link}
                                                    readOnly
                                                    aria-label="Link de invitación"
                                                    onFocus={(e) => e.target.select()}
                                                />
                                                <button type="button" className="btn btn-outline-primary btn-sm d-flex align-items-center gap-1" onClick={() => void copyLink()}>
                                                    {copied ? <Check size={14} /> : <Copy size={14} />}
                                                    {copied ? "Copiado" : "Copiar"}
                                                </button>
                                            </div>
                                            <p className="text-secondary small mb-0">
                                                Por seguridad el link se muestra solo ahora. Si se pierde, usa &quot;Nuevo link&quot; en la lista de invitaciones.
                                            </p>
                                        </div>
                                        <div className="modal-footer border-0 pt-0">
                                            <a
                                                className="btn btn-outline-secondary d-flex align-items-center gap-2"
                                                href={mailtoFor(inviteLink.email, inviteLink.name, inviteLink.link, inviteLink.expiresAt)}
                                            >
                                                <Mail size={15} /> Abrir en mi correo
                                            </a>
                                            <button type="button" className="btn btn-primary" onClick={closeInvite}>Listo</button>
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div className="modal-body">
                                            {inviteError && <div className="alert alert-danger py-2 mb-3">{inviteError}</div>}
                                            <div className="mb-3">
                                                <label htmlFor="invite-email" className="form-label fw-medium">Correo *</label>
                                                <input
                                                    id="invite-email"
                                                    autoFocus
                                                    type="email"
                                                    className="form-control"
                                                    placeholder="profesor@uandes.cl"
                                                    value={inviteForm.email}
                                                    onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                                                />
                                            </div>
                                            <div className="mb-3">
                                                <label htmlFor="invite-name" className="form-label fw-medium">
                                                    Nombre <span className="text-secondary fw-normal">(opcional; la persona lo puede corregir)</span>
                                                </label>
                                                <input
                                                    id="invite-name"
                                                    type="text"
                                                    className="form-control"
                                                    value={inviteForm.name}
                                                    onChange={(e) => setInviteForm({ ...inviteForm, name: e.target.value })}
                                                />
                                            </div>
                                            <div className="mb-1">
                                                <label htmlFor="invite-role" className="form-label fw-medium">Rol *</label>
                                                <select
                                                    id="invite-role"
                                                    className="form-select"
                                                    value={inviteForm.role}
                                                    onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value as InviteRole })}
                                                >
                                                    <option value="PROFESSOR">Profesor</option>
                                                    <option value="ADMIN">Administrador</option>
                                                </select>
                                            </div>
                                        </div>
                                        <div className="modal-footer border-0 pt-0">
                                            <button type="button" className="btn btn-outline-secondary" onClick={closeInvite}>Cancelar</button>
                                            <button
                                                type="button"
                                                className="btn btn-primary d-flex align-items-center gap-2"
                                                onClick={() => void handleInvite()}
                                                disabled={inviting}
                                            >
                                                {inviting ? <span className="spinner-border spinner-border-sm" /> : <UserPlus size={15} />}
                                                Crear invitación
                                            </button>
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="modal-backdrop fade show" onClick={closeInvite} />
                </>
            )}

            {/* Edit Modal */}
            {editUser && (
                <>
                    <div className="modal fade show d-block" tabIndex={-1} role="dialog">
                        <div className="modal-dialog modal-dialog-centered">
                            <div className="modal-content border-0 app-card">
                                <div className="modal-header border-0 pb-0">
                                    <h2 className="modal-title fs-5 fw-bold">Editar usuario</h2>
                                    <button type="button" className="btn-close" onClick={closeEdit} aria-label="Cerrar" title="Cerrar" />
                                </div>
                                <div className="modal-body">
                                    {error && (
                                        <div className="alert alert-danger py-2 mb-3">{error}</div>
                                    )}
                                    <div className="mb-3">
                                        <label htmlFor="user-name" className="form-label fw-medium">Nombre completo *</label>
                                        <input
                                            id="user-name"
                                            autoFocus
                                            type="text"
                                            className="form-control"
                                            placeholder="Nombre completo"
                                            value={form.name}
                                            onChange={(e) => setForm({ ...form, name: e.target.value })}
                                        />
                                    </div>
                                    <div className="mb-3">
                                        <label htmlFor="user-email" className="form-label fw-medium">Email *</label>
                                        <input
                                            id="user-email"
                                            type="email"
                                            className="form-control"
                                            placeholder="usuario@ejemplo.cl"
                                            value={form.email}
                                            onChange={(e) => setForm({ ...form, email: e.target.value })}
                                        />
                                    </div>
                                    {editUser.role !== "STUDENT" && (
                                        <div className="mb-3">
                                            <label htmlFor="user-password" className="form-label fw-medium">
                                                Nueva contraseña <span className="text-secondary fw-normal">(vacío = sin cambio)</span>
                                            </label>
                                            <input
                                                id="user-password"
                                                type="password"
                                                className="form-control"
                                                placeholder="••••••••"
                                                autoComplete="new-password"
                                                value={form.password}
                                                onChange={(e) => setForm({ ...form, password: e.target.value })}
                                            />
                                            <div className="form-text">Para cuando alguien olvida su contraseña: pónsela y pídele que la cambie en Configuración.</div>
                                        </div>
                                    )}
                                    <div className="row g-3">
                                        <div className={form.role === "PROFESSOR" ? "col-12" : "col-6"}>
                                            <label htmlFor="user-role" className="form-label fw-medium">Rol *</label>
                                            <select
                                                id="user-role"
                                                className="form-select"
                                                title="Seleccionar rol"
                                                value={form.role}
                                                disabled={editUser.role === "STUDENT"}
                                                onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
                                            >
                                                {editUser.role === "STUDENT" && <option value="STUDENT">Estudiante</option>}
                                                <option value="PROFESSOR">Profesor</option>
                                                <option value="ADMIN">Admin</option>
                                            </select>
                                        </div>
                                        {form.role === "PROFESSOR" && (
                                            <>
                                                <div className="col-6">
                                                    <label htmlFor="user-correction-limit" className="form-label fw-medium">
                                                        Límite correc.
                                                        <span className="text-secondary fw-normal ms-1">(vacío = ∞)</span>
                                                    </label>
                                                    <input
                                                        id="user-correction-limit"
                                                        type="number"
                                                        min={0}
                                                        className="form-control"
                                                        placeholder="Sin límite"
                                                        value={form.correctionLimit}
                                                        onChange={(e) => setForm({ ...form, correctionLimit: e.target.value })}
                                                    />
                                                </div>
                                                <div className="col-6">
                                                    <label htmlFor="user-token-limit" className="form-label fw-medium">
                                                        Límite tokens/correc.
                                                        <span className="text-secondary fw-normal ms-1">(vacío = {DEFAULT_MAX_TOKENS})</span>
                                                    </label>
                                                    <input
                                                        id="user-token-limit"
                                                        type="number"
                                                        min={256}
                                                        max={DEFAULT_MAX_TOKENS}
                                                        className="form-control"
                                                        placeholder={String(DEFAULT_MAX_TOKENS)}
                                                        value={form.maxTokensPerCorrection}
                                                        onChange={(e) => setForm({ ...form, maxTokensPerCorrection: e.target.value })}
                                                    />
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </div>
                                <div className="modal-footer border-0 pt-0">
                                    <button type="button" className="btn btn-outline-secondary" onClick={closeEdit}>
                                        Cancelar
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-primary d-flex align-items-center gap-2"
                                        onClick={() => void handleSave()}
                                        disabled={saving}
                                    >
                                        {saving && <span className="spinner-border spinner-border-sm" />}
                                        Guardar cambios
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="modal-backdrop fade show" onClick={closeEdit} />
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
