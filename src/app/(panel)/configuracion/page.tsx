"use client";
import { useEffect, useState } from "react";
import { Lock, Save, User } from "lucide-react";
import { Card } from "@/components/common";
import { RoutingTable } from "./RoutingTable";

// 27-sep-2026: antes era una maqueta (ningún botón hacía nada). Ahora: perfil
// (nombre editable; correo y rol los administra el ADMIN) y cambio de
// contraseña. Se quitaron 2FA, sesiones activas y eliminar cuenta, que no
// estaban implementados.

type Account = { id: string; name: string; email: string; role: string; createdAt: string };

const ROLE_LABELS: Record<string, string> = { ADMIN: "Administrador", PROFESSOR: "Profesor", STUDENT: "Estudiante" };

type Message = { kind: "ok" | "error"; text: string } | null;

export default function ConfiguracionPage() {
    const [account, setAccount] = useState<Account | null>(null);
    const [name, setName] = useState("");
    const [savingName, setSavingName] = useState(false);
    const [nameMsg, setNameMsg] = useState<Message>(null);

    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [savingPassword, setSavingPassword] = useState(false);
    const [passwordMsg, setPasswordMsg] = useState<Message>(null);

    useEffect(() => {
        void fetch("/api/account")
            .then((r) => r.json())
            .then((d: { success: boolean; user?: Account }) => {
                if (d.success && d.user) {
                    setAccount(d.user);
                    setName(d.user.name);
                }
            });
    }, []);

    async function saveName(e: React.FormEvent) {
        e.preventDefault();
        setSavingName(true);
        setNameMsg(null);
        const res = await fetch("/api/account", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
        });
        const d = await res.json() as { success: boolean; error?: string; user?: Account };
        if (d.success && d.user) {
            setAccount((prev) => prev ? { ...prev, name: d.user!.name } : prev);
            setNameMsg({ kind: "ok", text: "Nombre actualizado." });
        } else {
            setNameMsg({ kind: "error", text: d.error ?? "No se pudo guardar." });
        }
        setSavingName(false);
    }

    async function savePassword(e: React.FormEvent) {
        e.preventDefault();
        setPasswordMsg(null);
        if (newPassword !== confirmPassword) {
            setPasswordMsg({ kind: "error", text: "La confirmación no coincide con la nueva contraseña." });
            return;
        }
        setSavingPassword(true);
        const res = await fetch("/api/account/password", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ currentPassword, newPassword }),
        });
        const d = await res.json() as { success: boolean; error?: string };
        if (d.success) {
            setCurrentPassword("");
            setNewPassword("");
            setConfirmPassword("");
            setPasswordMsg({ kind: "ok", text: "Contraseña actualizada." });
        } else {
            setPasswordMsg({ kind: "error", text: d.error ?? "No se pudo cambiar la contraseña." });
        }
        setSavingPassword(false);
    }

    const nameChanged = !!account && name.trim() !== account.name;

    return (
        <div className="container-fluid px-0">
            <div className="mb-4">
                <h1 className="h2 fw-bold mb-1">Configuración</h1>
                <p className="text-secondary mb-0">Datos de tu cuenta y contraseña{account?.role === "ADMIN" ? ", y la tabla de ruteo de la corrección" : ""}.</p>
            </div>

            <div className="row g-3">
                <div className="col-12 col-lg-6">
                    <Card hover={false} className="border-0">
                        <h2 className="h5 fw-semibold d-flex align-items-center gap-2 mb-3"><User size={18} /> Perfil</h2>
                        {!account ? (
                            <div className="spinner-border spinner-border-sm text-primary" role="status" />
                        ) : (
                            <form onSubmit={(e) => void saveName(e)}>
                                <div className="mb-3">
                                    <label htmlFor="cfg-name" className="form-label">Nombre</label>
                                    <input id="cfg-name" className="form-control" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
                                </div>
                                <div className="row g-3 mb-3">
                                    <div className="col-md-7">
                                        <div className="form-label">Correo</div>
                                        <div className="form-control-plaintext py-0">{account.email}</div>
                                    </div>
                                    <div className="col-md-5">
                                        <div className="form-label">Rol</div>
                                        <div className="form-control-plaintext py-0">{ROLE_LABELS[account.role] ?? account.role}</div>
                                    </div>
                                </div>
                                <p className="text-secondary small">El correo y el rol los administra un administrador.</p>
                                {nameMsg && <div className={`alert py-2 small ${nameMsg.kind === "ok" ? "alert-success" : "alert-danger"}`}>{nameMsg.text}</div>}
                                <button type="submit" className="btn btn-primary d-inline-flex align-items-center gap-2" disabled={!nameChanged || savingName}>
                                    {savingName ? <span className="spinner-border spinner-border-sm" role="status" /> : <Save size={16} />}
                                    Guardar nombre
                                </button>
                            </form>
                        )}
                    </Card>
                </div>

                <div className="col-12 col-lg-6">
                    <Card hover={false} className="border-0">
                        <h2 className="h5 fw-semibold d-flex align-items-center gap-2 mb-3"><Lock size={18} /> Cambiar contraseña</h2>
                        <form onSubmit={(e) => void savePassword(e)}>
                            <div className="mb-3">
                                <label htmlFor="cfg-current" className="form-label">Contraseña actual</label>
                                <input id="cfg-current" type="password" className="form-control" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
                            </div>
                            <div className="mb-3">
                                <label htmlFor="cfg-new" className="form-label">Nueva contraseña</label>
                                <input id="cfg-new" type="password" className="form-control" autoComplete="new-password" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
                                <div className="form-text">Al menos 8 caracteres.</div>
                            </div>
                            <div className="mb-3">
                                <label htmlFor="cfg-confirm" className="form-label">Confirmar nueva contraseña</label>
                                <input id="cfg-confirm" type="password" className="form-control" autoComplete="new-password" minLength={8} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
                            </div>
                            {passwordMsg && <div className={`alert py-2 small ${passwordMsg.kind === "ok" ? "alert-success" : "alert-danger"}`}>{passwordMsg.text}</div>}
                            <button type="submit" className="btn btn-primary d-inline-flex align-items-center gap-2" disabled={savingPassword}>
                                {savingPassword ? <span className="spinner-border spinner-border-sm" role="status" /> : <Lock size={16} />}
                                Cambiar contraseña
                            </button>
                        </form>
                    </Card>
                </div>

                {/* 06-nov-2026: la tabla de ruteo solo la edita el ADMIN (la API también lo exige). */}
                {account?.role === "ADMIN" && (
                    <div className="col-12">
                        <RoutingTable />
                    </div>
                )}
            </div>
        </div>
    );
}
