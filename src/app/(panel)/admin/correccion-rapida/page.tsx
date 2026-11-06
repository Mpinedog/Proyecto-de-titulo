import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { QuickGrading } from "./QuickGrading";

// 06-nov-2026: corrección rápida (solo ADMIN): el pipeline completo de
// corrección sobre una pauta y exámenes subidos acá, sin curso ni evaluación
// (ver src/lib/quickGradingServer.ts).

export default async function QuickGradingPage() {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") redirect("/inicio");

    return (
        <div className="container-fluid px-0">
            <div className="mb-3">
                <h1 className="h2 fw-bold mb-1">Corrección rápida</h1>
                <p className="text-secondary mb-0">
                    Sube una pauta y exámenes y corrígelos con el mismo pipeline de producción (Agente de pauta → Router → Ingesta → Grader), sin crear un curso ni una evaluación.
                    Nada de esto aparece en los cursos ni en las notas; cada llamada queda en Ejecuciones.
                </p>
            </div>
            <QuickGrading />
        </div>
    );
}
