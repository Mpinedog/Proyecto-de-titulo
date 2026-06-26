"use client";
import Link from "next/link";
import { LayoutDashboard, FileText, Settings, BarChart3, Plus, Menu, X, BookOpen, LogOut, User, ShieldCheck } from "lucide-react";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";

type Me = { id: string; name: string; email: string; role: string };

export function Header() {
    return (
        <header className="app-navbar sticky-top">
            <div className="container-fluid px-4 py-3 d-flex justify-content-between align-items-center">
                <Link href="/dashboard" className="text-decoration-none fw-bold fs-4 app-title-gradient">
                    ExamAI
                </Link>
                <div className="d-none d-md-flex align-items-center gap-3 text-secondary">
                    <span className="small">Escaneo</span>
                    <span className="small">Transcripción</span>
                    <span className="small">Evaluación IA</span>
                </div>
            </div>
        </header>
    );
}

export function Sidebar() {
    const router = useRouter();
    const [isOpen, setIsOpen] = useState(false);
    const [me, setMe] = useState<Me | null>(null);

    useEffect(() => {
        fetch("/api/auth/me")
            .then((r) => r.json())
            .then((d: { success: boolean; user?: Me }) => { if (d.success && d.user) setMe(d.user); })
            .catch(() => null);
    }, []);

    async function handleLogout() {
        await fetch("/api/auth/logout", { method: "POST" });
        router.push("/login");
    }

    const menuItems = [
        { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
        { href: "/dashboard/cursos", label: "Cursos", icon: BookOpen },
        { href: "/dashboard/nuevo-escaneo", label: "Nuevo Escaneo", icon: Plus },
        { href: "/dashboard/mis-examenes", label: "Mis Exámenes", icon: FileText },
        { href: "/dashboard/resultados", label: "Resultados", icon: BarChart3 },
        { href: "/dashboard/configuracion", label: "Configuración", icon: Settings },
        ...(me?.role === "ADMIN"
            ? [{ href: "/dashboard/admin", label: "Administración", icon: ShieldCheck }]
            : []),
    ];

    return (
        <>
            <button
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                className="btn btn-outline-primary d-md-none position-fixed sidebar-toggle"
            >
                {isOpen ? <X /> : <Menu />}
            </button>

            <aside className={`${isOpen ? "d-block" : "d-none"} d-md-block border-end bg-white app-sidebar d-flex flex-column`}>
                <nav className="p-3 d-flex flex-column gap-2 flex-grow-1">
                    {menuItems.map(({ href, label, icon: Icon }) => (
                        <Link
                            key={href}
                            href={href}
                            onClick={() => setIsOpen(false)}
                            className="sidebar-link text-decoration-none d-flex align-items-center gap-2 px-3 py-2"
                        >
                            <Icon size={18} />
                            <span className="fw-medium">{label}</span>
                        </Link>
                    ))}
                </nav>

                {me && (
                    <div className="p-3 border-top">
                        <div className="d-flex align-items-center gap-2 mb-2">
                            <div className="rounded-circle bg-primary-subtle text-primary d-flex align-items-center justify-content-center" style={{ width: 32, height: 32, flexShrink: 0 }}>
                                <User size={14} />
                            </div>
                            <div className="overflow-hidden">
                                <div className="fw-medium small text-truncate">{me.name}</div>
                                <div className="text-secondary" style={{ fontSize: "0.7rem" }}>{me.role === "PROFESSOR" ? "Profesor/a" : me.role === "ADMIN" ? "Admin" : "Estudiante"}</div>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => void handleLogout()}
                            className="btn btn-outline-danger btn-sm w-100 d-flex align-items-center justify-content-center gap-2"
                        >
                            <LogOut size={14} /> Cerrar sesión
                        </button>
                    </div>
                )}
            </aside>
        </>
    );
}

export function Footer() {
    return (
        <footer className="mt-4 py-3 border-top bg-white">
            <div className="container-fluid text-center text-secondary small">
                <p>© 2026 ExamAI. Todos los derechos reservados.</p>
            </div>
        </footer>
    );
}
