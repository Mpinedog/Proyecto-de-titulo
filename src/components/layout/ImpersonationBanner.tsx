"use client";
import { useEffect, useState } from "react";
import { Eye } from "lucide-react";

// 26-nov-2026: franja visible mientras un ADMIN ve la app como un profesor
// (solo lectura, ver /api/admin/impersonation y src/proxy.ts).

type Me = { name: string; impersonatedBy?: { id: string; name: string } };

export function ImpersonationBanner() {
    const [me, setMe] = useState<Me | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        fetch("/api/auth/me")
            .then((r) => r.json())
            .then((d: { success: boolean; user?: Me }) => { if (d.success && d.user) setMe(d.user); })
            .catch(() => null);
    }, []);

    if (!me?.impersonatedBy) return null;

    async function stop() {
        setBusy(true);
        const res = await fetch("/api/admin/impersonation", { method: "DELETE" }).catch(() => null);
        const json = await res?.json().catch(() => null) as { redirectTo?: string } | null;
        window.location.assign(json?.redirectTo ?? "/admin/usuarios");
    }

    return (
        <div className="alert alert-warning rounded-0 border-0 border-bottom mb-0 py-2 px-3 d-flex flex-wrap align-items-center justify-content-between gap-2" role="status">
            <span className="small d-flex align-items-center gap-2">
                <Eye size={15} />
                <span>
                    Estás viendo Mateo como <strong>{me.name}</strong>, en solo lectura. Lo que hagas no se guarda.
                </span>
            </span>
            <button type="button" className="btn btn-sm btn-dark" onClick={() => void stop()} disabled={busy}>
                Volver a mi cuenta
            </button>
        </div>
    );
}
