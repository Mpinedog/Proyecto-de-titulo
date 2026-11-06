import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { AdminTabs } from "../../AdminTabs";
import { LabNav } from "../LabNav";
import { LabResults } from "./LabResults";

// 06-nov-2026: resultados del laboratorio de transcripción: todos los
// experimentos, cómo evolucionan las métricas y la comparación por modelo y por examen.

export default async function LabResultsPage() {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") redirect("/inicio");

    return (
        <div className="container-fluid px-0">
            <div className="mb-3">
                <h1 className="h2 fw-bold mb-1">Laboratorio de transcripción</h1>
                <p className="text-secondary mb-0">
                    Resultados de todos los experimentos: cómo cambian las métricas de un experimento a otro, qué modelo rinde mejor y qué exámenes cuestan más.
                </p>
            </div>
            <AdminTabs active="laboratorio" />
            <LabNav active="resultados" />
            <LabResults />
        </div>
    );
}
