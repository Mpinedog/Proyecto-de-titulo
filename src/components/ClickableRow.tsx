"use client";
import { useRouter } from "next/navigation";

// 27-sep-2026: fila de tabla que lleva a `href` al hacer clic en cualquier
// parte (en vez de un botón "Ver" al final). También funciona con teclado
// (Tab + Enter). Si la fila tiene enlaces o botones propios, esos mandan.
export function ClickableRow({ href, children, className = "" }: { href: string; children: React.ReactNode; className?: string }) {
    const router = useRouter();
    return (
        <tr
            className={`app-row-link ${className}`}
            role="link"
            tabIndex={0}
            onClick={(e) => {
                if ((e.target as HTMLElement).closest("a, button, input, select, textarea")) return;
                if (e.ctrlKey || e.metaKey) window.open(href, "_blank");
                else router.push(href);
            }}
            onKeyDown={(e) => {
                if (e.key === "Enter") router.push(href);
            }}
        >
            {children}
        </tr>
    );
}
