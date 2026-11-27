import Link from "next/link";

// 27-sep-2026: navegación entre las secciones del panel de administración.
const TABS = [
    { key: "resumen", href: "/admin", label: "Resumen" },
    { key: "ejecuciones", href: "/admin/ejecuciones", label: "Ejecuciones" },
    { key: "usuarios", href: "/admin/usuarios", label: "Usuarios" },
    { key: "actividad", href: "/admin/actividad", label: "Actividad" },
    { key: "laboratorio", href: "/admin/laboratorio", label: "Laboratorio de transcripción" },
] as const;

export function AdminTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
    return (
        <ul className="nav nav-tabs mb-4">
            {TABS.map((t) => (
                <li key={t.key} className="nav-item">
                    <Link href={t.href} className={`nav-link ${active === t.key ? "active" : ""}`} aria-current={active === t.key ? "page" : undefined}>
                        {t.label}
                    </Link>
                </li>
            ))}
        </ul>
    );
}
