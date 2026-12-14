import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { loadProfessorUsage } from "@/lib/professorUsageServer";
import { BudgetSection, SessionsSection, SpendSection } from "@/components/usage/UsageSections";

// 04-dic-2026: pestaña «Uso de IA» de cada profesor: su gasto, cuánto le queda
// y en qué usó su saldo. Es la misma ficha que ve el ADMIN en
// /admin/profesores/[id] (src/lib/professorUsageServer.ts), en segunda persona,
// sin editar los topes y sin las señales internas. Solo lectura.

export default async function UsoPage() {
    const session = await getSession();
    if (!session) redirect("/login");
    if (session.role === "STUDENT") redirect("/inicio");

    const data = await loadProfessorUsage(session.id);
    if (!data) redirect("/inicio");

    return (
        <div className="container-fluid px-0">
            <div className="mb-4">
                <h1 className="h2 fw-bold mb-1">Uso de IA</h1>
                <p className="text-secondary mb-0">
                    Lo que has gastado en corregir con IA, cuánto te queda y en qué lo usaste. Cuenta lo que se gasta en los cursos a tu cargo,
                    también lo que corrigen los profesores a los que diste acceso. Los montos son estimados en dólares, según el precio de cada modelo.
                </p>
            </div>
            <BudgetSection data={data} audience="self" />
            <SpendSection data={data} audience="self" />
            <SessionsSection data={data} audience="self" />
        </div>
    );
}
