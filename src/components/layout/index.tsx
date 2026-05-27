"use client";
import Link from "next/link";
import { LayoutDashboard, FileText, Settings, BarChart3, Plus, Menu, X } from "lucide-react";
import { useState } from "react";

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
    const [isOpen, setIsOpen] = useState(false);

    const menuItems = [
        { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
        { href: "/dashboard/nuevo-escaneo", label: "Nuevo Escaneo", icon: Plus },
        { href: "/dashboard/mis-examenes", label: "Mis Exámenes", icon: FileText },
        { href: "/dashboard/resultados", label: "Resultados", icon: BarChart3 },
        { href: "/dashboard/configuracion", label: "Configuración", icon: Settings },
    ];

    return (
        <>
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="btn btn-outline-primary d-md-none position-fixed sidebar-toggle"
            >
                {isOpen ? <X /> : <Menu />}
            </button>

            <aside className={`${isOpen ? "d-block" : "d-none"} d-md-block border-end bg-white app-sidebar`}>
                <nav className="p-3 d-flex flex-column gap-2">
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
