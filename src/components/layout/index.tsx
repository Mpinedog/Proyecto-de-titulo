"use client";
import Link from "next/link";
import {
    LayoutDashboard,
    FileText,
    Settings,
    Menu,
    X,
    BookOpen,
    LogOut,
    ShieldCheck,
    ScanLine,
    Sparkles,
    FlaskConical,
    TrendingUp,
    Zap,
    Cpu,
    Wallet,
} from "lucide-react";
import { useState, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";

const LAB_HREF = "/admin/laboratorio";
const LAB_RESULTS_HREF = "/admin/laboratorio/resultados";
const QUICK_HREF = "/admin/correccion-rapida";
const MODELS_HREF = "/admin/modelos";

type Me = { id: string; name: string; email: string; role: string };

function roleLabel(role: string) {
    if (role === "PROFESSOR") return "Profesor/a";
    if (role === "ADMIN") return "Administrador/a";
    return "Estudiante";
}

function initials(name?: string | null) {
    return (
        (name ?? "")
            .split(" ")
            .filter(Boolean)
            .slice(0, 2)
            .map((p) => p[0]?.toUpperCase() ?? "")
            .join("") || "?"
    );
}

export function Header() {
    return (
        <header className="app-navbar sticky-top">
            <div className="container-fluid h-100 px-3 px-md-4 d-flex justify-content-between align-items-center">
                <Link href="/inicio" className="app-brand">
                    <span className="app-brand-mark">
                        <ScanLine size={17} strokeWidth={2.2} />
                    </span>
                    Mateo
                </Link>
                <div className="d-none d-md-flex align-items-center gap-2">
                    <span className="app-topbar-chip">
                        <Sparkles size={12} />
                        Corrección asistida por IA
                    </span>
                </div>
            </div>
        </header>
    );
}

export function Sidebar() {
    const router = useRouter();
    const pathname = usePathname();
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

    // Los ítems se agrupan para que el sidebar se lea como un índice y no como
    // una lista plana de siete enlaces.
    const groups: { label: string | null; items: { href: string; label: string; icon: typeof LayoutDashboard }[] }[] = [
        {
            label: null,
            items: [
                { href: "/inicio", label: "Inicio", icon: LayoutDashboard },
                { href: "/cursos", label: "Cursos", icon: BookOpen },
            ],
        },
        {
            label: "Corrección",
            items: [
                // 27-sep-2026: "Nuevo escaneo" y "Mis exámenes" se quitaron: los
                // exámenes se ingresan desde la evaluación, y las entregas y los
                // resultados se ven en una sola vista.
                { href: "/entregas", label: "Entregas", icon: FileText },
            ],
        },
        // 06-nov-2026: el laboratorio de transcripción tiene su propio acceso
        // (antes solo era una pestaña de Administración).
        ...(me?.role === "ADMIN"
            ? [{
                label: "Experimentos",
                items: [
                    { href: LAB_HREF, label: "Laboratorio de transcripción", icon: FlaskConical },
                    { href: LAB_RESULTS_HREF, label: "Resultados del laboratorio", icon: TrendingUp },
                    { href: QUICK_HREF, label: "Corrección rápida", icon: Zap },
                    { href: MODELS_HREF, label: "Modelos (Bedrock)", icon: Cpu },
                ],
            }]
            : []),
        {
            label: "Cuenta",
            items: [
                // 04-dic-2026: gasto en IA, cuánto queda y en qué se usó (src/app/(panel)/uso).
                { href: "/uso", label: "Uso de IA", icon: Wallet },
                { href: "/configuracion", label: "Configuración", icon: Settings },
                // 11-oct-2026: se quitó "Portal del estudiante" del menú: el portal
                // está cerrado (ver src/proxy.ts) y el enlace llevaba al login.
                ...(me?.role === "ADMIN" ? [{ href: "/admin", label: "Administración", icon: ShieldCheck }] : []),
            ],
        },
    ];

    function isActive(href: string) {
        if (href === "/inicio") return pathname === "/inicio";
        // El laboratorio vive bajo /admin, pero en el menú es su propio ítem.
        if (href === "/admin" && (pathname.startsWith(LAB_HREF) || pathname.startsWith(QUICK_HREF) || pathname.startsWith(MODELS_HREF))) return false;
        if (href === LAB_HREF) return pathname === LAB_HREF;
        return pathname === href || pathname.startsWith(`${href}/`);
    }

    return (
        <>
            <button
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                className="btn btn-outline-secondary btn-sm d-md-none position-fixed sidebar-toggle"
                aria-label={isOpen ? "Cerrar menú" : "Abrir menú"}
                aria-expanded={isOpen}
            >
                {isOpen ? <X size={18} /> : <Menu size={18} />}
            </button>

            <aside className={`${isOpen ? "d-block" : "d-none"} d-md-flex app-sidebar flex-column flex-shrink-0`}>
                <nav className="app-sidebar-nav flex-grow-1" aria-label="Navegación principal">
                    {groups.map((group, gi) => (
                        <div key={group.label ?? `g${gi}`}>
                            {group.label && <div className="app-nav-group-label">{group.label}</div>}
                            {group.items.map(({ href, label, icon: Icon }) => (
                                <Link
                                    key={href}
                                    href={href}
                                    onClick={() => setIsOpen(false)}
                                    aria-current={isActive(href) ? "page" : undefined}
                                    className={`sidebar-link ${isActive(href) ? "active" : ""}`}
                                >
                                    <Icon size={17} />
                                    <span>{label}</span>
                                </Link>
                            ))}
                        </div>
                    ))}
                </nav>

                {me && (
                    <div className="app-sidebar-footer">
                        <div className="app-user-card">
                            <span className="app-avatar" aria-hidden="true">{initials(me.name)}</span>
                            <div className="overflow-hidden">
                                <div className="app-user-name text-truncate">{me.name}</div>
                                <div className="app-user-role">{roleLabel(me.role)}</div>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => void handleLogout()}
                            className="btn btn-outline-secondary btn-sm w-100 d-flex align-items-center justify-content-center gap-2"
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
        <footer className="py-3 border-top bg-white">
            <div className="container-fluid px-3 px-md-4 d-flex flex-wrap justify-content-between gap-2 text-secondary small">
                <span>© 2026 Mateo</span>
                <span className="text-muted">Escaneo · Corrección IA · Revisión docente</span>
            </div>
        </footer>
    );
}
