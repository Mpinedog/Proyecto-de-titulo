"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LogIn, ScanLine, Sparkles, ShieldCheck, BarChart3 } from "lucide-react";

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

    const highlights = [
        { icon: ScanLine, title: "Escanea y sube", text: "Fotos o PDF de las pruebas, junto con la pauta del profesor." },
        { icon: Sparkles, title: "Corrección con IA", text: "El modelo lee la prueba manuscrita y propone puntaje por pregunta." },
        { icon: ShieldCheck, title: "Auditoría docente", text: "Cada nota pasa por tu revisión antes de publicarse." },
        { icon: BarChart3, title: "Resultados y análisis", text: "Distribución de notas, exportación a Excel y trazabilidad del modelo." },
    ];

    return (
        <div className="min-vh-100 d-lg-flex">
            {/* Panel de marca */}
            <aside className="d-none d-lg-flex flex-column justify-content-between p-5 app-login-aside">
                <div className="app-brand app-brand-invert">
                    <span className="app-brand-mark app-brand-mark-invert">
                        <ScanLine size={17} strokeWidth={2.2} />
                    </span>
                    ExamAI
                </div>

                <div className="tw:max-w-md">
                    <h1 className="app-login-headline">
                        Corrige exámenes escritos sin perder el criterio docente.
                    </h1>
                    <p className="app-login-lede">
                        Plataforma de evaluación asistida por inteligencia artificial para cursos universitarios.
                    </p>
                    <ul className="app-login-list">
                        {highlights.map(({ icon: Icon, title, text }) => (
                            <li key={title}>
                                <span className="app-login-list-icon">
                                    <Icon size={15} />
                                </span>
                                <div>
                                    <strong>{title}</strong>
                                    <span>{text}</span>
                                </div>
                            </li>
                        ))}
                    </ul>
                </div>

                <p className="app-login-foot mb-0">
                    Proyecto de Título · Ingeniería Civil en Computación
                </p>
            </aside>

            {/* Formulario */}
            <main className="flex-grow-1 d-flex align-items-center justify-content-center p-3 p-md-5">
                <div className="w-100 tw:max-w-sm">
                    <div className="d-lg-none text-center mb-4">
                        <div className="app-brand justify-content-center">
                            <span className="app-brand-mark">
                                <ScanLine size={17} strokeWidth={2.2} />
                            </span>
                            ExamAI
                        </div>
                    </div>

                    <div className="mb-4">
                        <h2 className="app-page-title mb-1">Iniciar sesión</h2>
                        <p className="text-secondary small mb-0">Ingresa con tu cuenta institucional.</p>
                    </div>

                    <form onSubmit={(e) => void handleSubmit(e)} noValidate={false}>
                        <div className="mb-3">
                            <label htmlFor="email" className="form-label">Correo electrónico</label>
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
                            <label htmlFor="password" className="form-label">Contraseña</label>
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
                            <div className="alert alert-danger py-2 small mb-3" role="alert">{error}</div>
                        )}

                        <button
                            type="submit"
                            className="btn btn-primary btn-lg w-100 d-flex align-items-center justify-content-center gap-2"
                            disabled={loading}
                        >
                            {loading ? <span className="spinner-border spinner-border-sm" role="status" /> : <LogIn size={16} />}
                            {loading ? "Ingresando..." : "Ingresar"}
                        </button>
                    </form>

                    <div className="app-login-demo mt-4">
                        <p className="app-eyebrow mb-2">Cuentas de demostración</p>
                        <div className="d-flex flex-column gap-1">
                            {demos.map((d) => (
                                <button
                                    key={d.email}
                                    type="button"
                                    className="btn btn-outline-secondary btn-sm text-start d-flex align-items-center gap-2"
                                    onClick={() => { setEmail(d.email); setPassword("demo1234"); }}
                                >
                                    <span className="fw-semibold">{d.label}</span>
                                    <span className="text-secondary text-truncate">{d.email}</span>
                                </button>
                            ))}
                        </div>
                        <p className="text-muted small mb-0 mt-2">
                            Contraseña: <code>demo1234</code>
                        </p>
                    </div>
                </div>
            </main>
        </div>
    );
}
