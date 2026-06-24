"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LogIn } from "lucide-react";

export default function LoginPage() {
    const router = useRouter();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setError("");
        setLoading(true);
        try {
            const res = await fetch("/api/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password }),
            });
            const data = await res.json() as { success: boolean; error?: string; redirectTo?: string };
            if (!data.success) {
                setError(data.error ?? "Credenciales inválidas");
                return;
            }
            router.push(data.redirectTo ?? "/dashboard");
        } catch {
            setError("Error de conexión. Intenta de nuevo.");
        } finally {
            setLoading(false);
        }
    }

    const demos = [
        { label: "Profesor", email: "m.gonzalez@examai.cl", role: "PROFESSOR" },
        { label: "Estudiante", email: "juan.garcia@alumnos.examai.cl", role: "STUDENT" },
    ];

    return (
        <div className="min-vh-100 d-flex align-items-center justify-content-center" style={{ background: "var(--bs-body-bg, #f8f9fa)" }}>
            <div className="w-100" style={{ maxWidth: 420 }}>
                <div className="text-center mb-4">
                    <h1 className="fw-bold fs-3 app-title-gradient">ExamAI</h1>
                    <p className="text-secondary small">Plataforma de evaluación con inteligencia artificial</p>
                </div>

                <div className="card border-0 shadow-sm rounded-4 p-4">
                    <h2 className="h5 fw-semibold mb-4">Iniciar sesión</h2>

                    <form onSubmit={(e) => void handleSubmit(e)}>
                        <div className="mb-3">
                            <label htmlFor="email" className="form-label small fw-medium">Correo electrónico</label>
                            <input
                                id="email"
                                type="email"
                                className="form-control"
                                placeholder="usuario@dominio.cl"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                autoComplete="email"
                                required
                            />
                        </div>

                        <div className="mb-3">
                            <label htmlFor="password" className="form-label small fw-medium">Contraseña</label>
                            <div className="input-group">
                                <input
                                    id="password"
                                    type={showPassword ? "text" : "password"}
                                    className="form-control"
                                    placeholder="••••••••"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    autoComplete="current-password"
                                    required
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
                        </div>

                        {error && (
                            <div className="alert alert-danger py-2 small mb-3">{error}</div>
                        )}

                        <button type="submit" className="btn btn-primary w-100 d-flex align-items-center justify-content-center gap-2" disabled={loading}>
                            {loading ? <span className="spinner-border spinner-border-sm" role="status" /> : <LogIn size={16} />}
                            {loading ? "Ingresando..." : "Ingresar"}
                        </button>
                    </form>
                </div>

                <div className="card border-0 shadow-sm rounded-4 p-3 mt-3">
                    <p className="small fw-medium text-secondary mb-2">Cuentas de demostración (contraseña: <code>demo1234</code>):</p>
                    <div className="d-flex flex-column gap-1">
                        {demos.map((d) => (
                            <button
                                key={d.email}
                                type="button"
                                className="btn btn-outline-secondary btn-sm text-start"
                                onClick={() => { setEmail(d.email); setPassword("demo1234"); }}
                            >
                                <span className="fw-medium">{d.label}:</span> {d.email}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
