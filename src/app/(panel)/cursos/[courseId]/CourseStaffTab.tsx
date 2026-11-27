"use client";
import { useCallback, useEffect, useState } from "react";
import { UserCheck, UserPlus, Trash2 } from "lucide-react";
import { Card, Button } from "@/components/common";

// 25-nov-2026: quién opera el curso. El profesor a cargo (lo cambia solo el
// ADMIN) y los profesores con acceso (los agregan o quitan el ADMIN y el
// profesor a cargo). Las cuentas se crean por invitación en Usuarios; a un
// invitado sin cuenta el acceso le queda pendiente en su invitación.

type Person = { id: string; name: string; email: string };
type Access = "admin" | "owner" | "collaborator";
type PendingInvite = { id: string; email: string; name: string | null; expiresAt: string };
type StaffData = { professor: Person; collaborators: Array<Person & { since: string }>; pending: PendingInvite[]; access: Access };
type StaffOption = Person & { role: string };

export function CourseStaffTab({ courseId, courseName, onChanged }: {
    courseId: string;
    courseName: string;
    onChanged: () => void;
}) {
    const [data, setData] = useState<StaffData | null>(null);
    const [error, setError] = useState("");
    const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);
    const [newOwner, setNewOwner] = useState("");
    const [email, setEmail] = useState("");
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState("");

    const load = useCallback(async () => {
        const res = await fetch(`/api/courses/${courseId}/collaborators`);
        const json = await res.json() as { success: boolean; error?: string } & Partial<StaffData>;
        if (json.success && json.professor && json.collaborators && json.access) {
            setData({ professor: json.professor, collaborators: json.collaborators, pending: json.pending ?? [], access: json.access });
            setNewOwner(json.professor.id);
            if (json.access === "admin") {
                // Solo el ADMIN ve la lista de cuentas (para elegir sin escribir el correo).
                const u = await fetch("/api/admin/users").then((r) => r.json()).catch(() => null) as { users?: StaffOption[] } | null;
                setStaffOptions((u?.users ?? []).filter((x) => x.role === "PROFESSOR" || x.role === "ADMIN"));
            }
        } else {
            setError(json.error ?? "No se pudo cargar quién tiene acceso al curso.");
        }
    }, [courseId]);

    useEffect(() => { void Promise.resolve().then(load); }, [load]);

    async function changeOwner() {
        if (!data || !newOwner || newOwner === data.professor.id) return;
        const target = staffOptions.find((s) => s.id === newOwner);
        if (!window.confirm(`¿Dejar a ${target?.name ?? "esta persona"} a cargo de "${courseName}"?\n${data.professor.name} dejará de tener acceso, salvo que se lo vuelvas a dar.`)) return;
        setBusy(true);
        setError("");
        try {
            const res = await fetch(`/api/courses/${courseId}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: courseName, professorId: newOwner }),
            });
            const json = await res.json() as { success: boolean; error?: string };
            if (!json.success) setError(json.error ?? "No se pudo cambiar el profesor a cargo.");
            await load();
            onChanged();
        } finally {
            setBusy(false);
        }
    }

    async function addCollaborator() {
        const value = email.trim();
        if (!value) return;
        setBusy(true);
        setError("");
        try {
            const res = await fetch(`/api/courses/${courseId}/collaborators`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: value }),
            });
            const json = await res.json() as { success: boolean; error?: string; pendingInvitation?: boolean };
            if (!json.success) setError(json.error ?? "No se pudo dar acceso.");
            else setEmail("");
            setNotice(json.success && json.pendingInvitation
                ? `${value} todavía no crea su cuenta: tendrá acceso a este curso apenas acepte su invitación.`
                : "");
            await load();
        } finally {
            setBusy(false);
        }
    }

    async function removePending(invite: PendingInvite) {
        if (!window.confirm(`¿Quitarle a ${invite.email} el acceso pendiente a "${courseName}"? Su invitación sigue vigente.`)) return;
        setBusy(true);
        setError("");
        setNotice("");
        try {
            const res = await fetch(`/api/courses/${courseId}/collaborators?invitationId=${encodeURIComponent(invite.id)}`, { method: "DELETE" });
            const json = await res.json() as { success: boolean; error?: string };
            if (!json.success) setError(json.error ?? "No se pudo quitar el acceso.");
            await load();
        } finally {
            setBusy(false);
        }
    }

    async function removeCollaborator(person: Person) {
        if (!window.confirm(`¿Quitarle a ${person.name} el acceso a "${courseName}"?`)) return;
        setBusy(true);
        setError("");
        try {
            const res = await fetch(`/api/courses/${courseId}/collaborators?userId=${encodeURIComponent(person.id)}`, { method: "DELETE" });
            const json = await res.json() as { success: boolean; error?: string };
            if (!json.success) setError(json.error ?? "No se pudo quitar el acceso.");
            await load();
        } finally {
            setBusy(false);
        }
    }

    if (!data) {
        return error
            ? <div className="alert alert-danger">{error}</div>
            : <div className="d-flex justify-content-center py-4"><div className="spinner-border text-primary" role="status" /></div>;
    }

    const canManage = data.access !== "collaborator";
    const isAdmin = data.access === "admin";
    const takenIds = new Set([data.professor.id, ...data.collaborators.map((c) => c.id)]);

    return (
        <div className="d-flex flex-column gap-3">
            {error && <div className="alert alert-danger mb-0">{error}</div>}
            {notice && <div className="alert alert-info mb-0">{notice}</div>}

            <Card className="border-0">
                <h2 className="h6 fw-semibold d-flex align-items-center gap-2 mb-3">
                    <UserCheck size={16} /> Profesor a cargo
                </h2>
                <p className="mb-1"><strong>{data.professor.name}</strong> <span className="text-secondary">· {data.professor.email}</span></p>
                <p className="small text-secondary mb-0">
                    Las correcciones con IA de este curso cuentan para su límite y su costo.
                </p>
                {isAdmin && (
                    <div className="d-flex flex-column flex-sm-row gap-2 mt-3">
                        <select
                            className="form-select"
                            value={newOwner}
                            onChange={(e) => setNewOwner(e.target.value)}
                            aria-label="Nuevo profesor a cargo"
                            disabled={busy}
                        >
                            {staffOptions.map((s) => (
                                <option key={s.id} value={s.id}>{s.name} · {s.email}{s.role === "ADMIN" ? " (admin)" : ""}</option>
                            ))}
                        </select>
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => void changeOwner()}
                            disabled={busy || newOwner === data.professor.id}
                        >
                            Cambiar
                        </Button>
                    </div>
                )}
            </Card>

            <Card className="border-0">
                <h2 className="h6 fw-semibold d-flex align-items-center gap-2 mb-1">
                    <UserPlus size={16} /> Profesores con acceso
                </h2>
                <p className="small text-secondary mb-3">
                    Pueden matricular alumnos, crear evaluaciones, corregir, revisar y exportar notas. No pueden borrar el curso ni cambiar quién tiene acceso.
                </p>

                {data.collaborators.length === 0 && data.pending.length === 0 ? (
                    <p className="text-secondary mb-0">Nadie más tiene acceso a este curso.</p>
                ) : (
                    <ul className="list-group list-group-flush mb-0">
                        {data.collaborators.map((c) => (
                            <li key={c.id} className="list-group-item px-0 d-flex justify-content-between align-items-center gap-2">
                                <span className="text-truncate"><strong>{c.name}</strong> <span className="text-secondary">· {c.email}</span></span>
                                {canManage && (
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline-danger flex-shrink-0"
                                        onClick={() => void removeCollaborator(c)}
                                        disabled={busy}
                                        aria-label={`Quitar acceso a ${c.name}`}
                                        title="Quitar acceso"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                )}
                            </li>
                        ))}
                        {data.pending.map((p) => (
                            <li key={p.id} className="list-group-item px-0 d-flex justify-content-between align-items-center gap-2">
                                <span className="text-truncate">
                                    <strong>{p.name || p.email}</strong>{p.name && <span className="text-secondary"> · {p.email}</span>}
                                    <span className="badge text-bg-warning ms-2">Invitación pendiente</span>
                                </span>
                                {canManage && (
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline-danger flex-shrink-0"
                                        onClick={() => void removePending(p)}
                                        disabled={busy}
                                        aria-label={`Quitar acceso pendiente a ${p.email}`}
                                        title="Quitar acceso"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}

                {canManage && (
                    <div className="mt-3">
                        <label className="form-label fw-medium" htmlFor="collaborator-email">Dar acceso a</label>
                        <div className="d-flex flex-column flex-sm-row gap-2">
                            <input
                                id="collaborator-email"
                                type="email"
                                className="form-control"
                                placeholder="correo@uandes.cl"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                onKeyDown={(e) => { if (e.key === "Enter") void addCollaborator(); }}
                                list={isAdmin ? "staff-emails" : undefined}
                                disabled={busy}
                            />
                            <Button type="button" onClick={() => void addCollaborator()} disabled={busy || !email.trim()}>
                                Dar acceso
                            </Button>
                        </div>
                        {isAdmin && (
                            <datalist id="staff-emails">
                                {staffOptions.filter((s) => !takenIds.has(s.id)).map((s) => (
                                    <option key={s.id} value={s.email}>{s.name}</option>
                                ))}
                            </datalist>
                        )}
                        <p className="small text-secondary mt-2 mb-0">
                            La persona tiene que tener cuenta en Mateo o una invitación pendiente (desde Usuarios). Si solo está invitada, tendrá acceso apenas cree su cuenta.
                        </p>
                    </div>
                )}
            </Card>
        </div>
    );
}
