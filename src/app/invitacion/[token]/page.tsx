"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, MailCheck, ScanLine, UserPlus } from "lucide-react";

// 11-oct-2026: aceptación de una invitación. La única forma de crear una cuenta
// con acceso a ExamAI: el ADMIN invita desde /admin/usuarios y la persona elige
// aquí su nombre y contraseña. Ver src/lib/invitations.ts.

type InvitationInfo = { email: string; name: string | null; roleLabel: string; expiresAt: string };

export default function InvitacionPage({ params }: { params: Promise<{ token: string }> }) {
    const { token } = use(params);
    const router = useRouter();
    const [info, setInfo] = useState<InvitationInfo | null>(null);
    const [loadError, setLoadError] = useState("");
    const [name, setName] = useState("");
    const [password, setPassword] = useState("");
    const [confirm, setConfirm] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const res = await fetch(`/api/invitations/${encodeURIComponent(token)}`);
                const data = await res.json() as { success: boolean; error?: string; invitation?: InvitationInfo };
                if (cancelled) return;
                if (!data.success || !data.invitation) {
                    setLoadError(data.error ?? "El link de invitación no es válido.");
                    return;
                }
                setInfo(data.invitation);
                setName(data.invitation.name ?? "");
            } catch {
                if (!cancelled) setLoadError("Error de conexión. Intenta de nuevo.");
            }
        })();
        return () => { cancelled = true; };
    }, [token]);

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setError("");
        if (password !== confirm) {
            setError("Las contraseñas no coinciden.");
            return;
        }
        setSaving(true);
        try {
            const res = await fetch(`/api/invitations/${encodeURIComponent(token)}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name, password }),
            });
            const data = await res.json() as { success: boolean; error?: string; redirectTo?: string };
            if (!data.success) {
                setError(data.error ?? "No se pudo crear la cuenta.");
                return;
            }
            router.push(data.redirectTo ?? "/inicio");
        } catch {
            setError("Error de conexión. Intenta de nuevo.");
        } finally {
            setSaving(false);
        }
    }

    return (
        <main className="min-vh-100 d-flex align-items-center justify-content-center p-3 p-md-5">
            <div className="w-100 tw:max-w-sm">
                <div className="text-center mb-4">
                    <div className="app-brand justify-content-center">
                        <span className="app-brand-mark">
                            <ScanLine size={17} strokeWidth={2.2} />
                        </span>
                        ExamAI
                    </div>
                </div>

                {!info && !loadError && (
                    <div className="text-center text-secondary py-5">
                        <span className="spinner-border spinner-border-sm me-2" role="status" />
                        Revisando la invitación...
                    </div>
                )}

                {loadError && (
                    <div className="text-center">
                        <h1 className="app-page-title mb-2">Invitación no disponible</h1>
                        <p className="text-secondary small mb-4">{loadError}</p>
                        <Link href="/login" className="btn btn-outline-secondary">Ir a iniciar sesión</Link>
                    </div>
                )}

                {info && (
                    <>
                        <div className="mb-4">
                            <h1 className="app-page-title mb-1">Crea tu cuenta</h1>
                            <p className="text-secondary small mb-0">
                                Te invitaron a ExamAI como <strong>{info.roleLabel}</strong>.
                            </p>
                        </div>

                        <form onSubmit={(e) => void handleSubmit(e)}>
                            <div className="mb-3">
                                <label htmlFor="inv-email" className="form-label">Correo electrónico</label>
                                <div className="input-group">
                                    <span className="input-group-text bg-white"><MailCheck size={15} /></span>
                                    <input id="inv-email" type="email" className="form-control" value={info.email} readOnly />
                                </div>
                                <div className="form-text">Es el correo al que llegó la invitación; con él vas a iniciar sesión.</div>
                            </div>

                            <div className="mb-3">
                                <label htmlFor="inv-name" className="form-label">Nombre completo</label>
                                <input
                                    id="inv-name"
                                    type="text"
                                    className="form-control"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    autoComplete="name"
                                    required
                                    minLength={3}
                                />
                            </div>

                            <div className="mb-3">
                                <label htmlFor="inv-password" className="form-label">Contraseña</label>
                                <div className="input-group">
                                    <input
                                        id="inv-password"
                                        type={showPassword ? "text" : "password"}
                                        className="form-control"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        autoComplete="new-password"
                                        required
                                        minLength={8}
                                    />
                                    <button
                                        type="button"
                                        className="btn btn-outline-secondary"
                                        onClick={() => setShowPassword((v) => !v)}
                                        aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                                    >
                                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                    </button>
                                </div>
                                <div className="form-text">Al menos 8 caracteres.</div>
                            </div>

                            <div className="mb-3">
                                <label htmlFor="inv-confirm" className="form-label">Repite la contraseña</label>
                                <input
                                    id="inv-confirm"
                                    type={showPassword ? "text" : "password"}
                                    className="form-control"
                                    value={confirm}
                                    onChange={(e) => setConfirm(e.target.value)}
                                    autoComplete="new-password"
                                    required
                                />
                            </div>

                            {error && <div className="alert alert-danger py-2 small mb-3" role="alert">{error}</div>}

                            <button
                                type="submit"
                                className="btn btn-primary btn-lg w-100 d-flex align-items-center justify-content-center gap-2"
                                disabled={saving}
                            >
                                {saving ? <span className="spinner-border spinner-border-sm" role="status" /> : <UserPlus size={16} />}
                                {saving ? "Creando cuenta..." : "Crear cuenta"}
                            </button>
                        </form>
                    </>
                )}
            </div>
        </main>
    );
}
