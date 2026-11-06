import Link from "next/link";

// 06-nov-2026: las dos vistas del laboratorio de transcripción.
export function LabNav({ active }: { active: "experimentos" | "resultados" }) {
    const items = [
        { key: "experimentos", href: "/admin/laboratorio", label: "Experimentos" },
        { key: "resultados", href: "/admin/laboratorio/resultados", label: "Resultados" },
    ] as const;
    return (
        <ul className="nav nav-pills small mb-3">
            {items.map((i) => (
                <li key={i.key} className="nav-item">
                    <Link href={i.href} className={`nav-link py-1 px-3 ${active === i.key ? "active" : ""}`} aria-current={active === i.key ? "page" : undefined}>
                        {i.label}
                    </Link>
                </li>
            ))}
        </ul>
    );
}
