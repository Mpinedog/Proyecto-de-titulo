import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getSession } from "@/lib/auth";
import { loadProfessorUsage } from "@/lib/professorUsageServer";
import { BudgetSection, SessionsSection, SpendSection } from "@/components/usage/UsageSections";
import { AdminTabs } from "../../AdminTabs";
import { ProfessorLimitEditor } from "../../ProfessorLimitEditor";
import { formatChile, timeAgo } from "../../activityView";

// 04-dic-2026: ficha de un profesor — cuánto le queda, en qué gastó y qué hizo
// (src/lib/professorUsage.ts). El gasto es el de los cursos a su cargo (el que
// cuenta para su tope); la actividad, la de su cuenta. El registro de actividad
// existe desde el 27-nov-2026. El profesor ve lo mismo, sin los editores ni las
// señales, en su pestaña «Uso de IA» (/uso).

export default async function ProfessorUsagePage({ params }: { params: Promise<{ id: string }> }) {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") redirect("/inicio");
    const { id } = await params;

    const data = await loadProfessorUsage(id);
    if (!data) notFound();
    const { user } = data;

    return (
        <div className="container-fluid px-0">
            <div className="mb-3">
                <Link href="/admin" className="small text-decoration-none d-inline-flex align-items-center gap-1 mb-2">
                    <ArrowLeft size={14} /> Volver al resumen
                </Link>
                <h1 className="h2 fw-bold mb-1">{user.name}</h1>
                <p className="text-secondary mb-0">
                    {user.email} · {user.role === "ADMIN" ? "Administrador" : "Profesor"} · cuenta creada el {formatChile(user.createdAt)} ·
                    último acceso: {timeAgo(user.lastSeenAt)} · {data.visits} {data.visits === 1 ? "entrada" : "entradas"}
                </p>
                <div className="d-flex gap-2 mt-2">
                    <Link href={`/admin/actividad?usuario=${user.id}`} className="btn btn-outline-secondary btn-sm">Ver toda su actividad</Link>
                    <Link href={`/admin/ejecuciones?profesor=${user.id}`} className="btn btn-outline-secondary btn-sm">Ver sus ejecuciones IA</Link>
                </div>
            </div>

            <AdminTabs active="resumen" />

            <BudgetSection
                data={data}
                audience="admin"
                costEditor={<ProfessorLimitEditor professorId={user.id} field="costLimitUsd" initialValue={user.costLimitUsd} nullLabel="Sin tope" />}
                correctionEditor={<ProfessorLimitEditor professorId={user.id} field="correctionLimit" initialValue={user.correctionLimit} />}
            />
            <SpendSection data={data} audience="admin" />
            <SessionsSection data={data} audience="admin" />
        </div>
    );
}
