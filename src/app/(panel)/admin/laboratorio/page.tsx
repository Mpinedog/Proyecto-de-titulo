import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { AdminTabs } from "../AdminTabs";
import { LabNav } from "./LabNav";
import { TranscriptionLab } from "./TranscriptionLab";

// 05-nov-2026: laboratorio para probar prompts del Agente de Ingesta.
// 06-nov-2026: con archivos propios (subidos o importados de entregas, sin
// tocarlas) y experimentos guardados en la base (ver /api/admin/transcription-lab).

export default async function LaboratorioPage() {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") redirect("/inicio");

    return (
        <div className="container-fluid px-0">
            <div className="mb-3">
                <h1 className="h2 fw-bold mb-1">Laboratorio de transcripción</h1>
                <p className="text-secondary mb-0">
                    Prueba prompts de transcripción sobre exámenes subidos acá o importados de una entrega. Cada experimento queda guardado con sus corridas; nada cambia las entregas ni sus correcciones, y cada llamada queda en Ejecuciones como &quot;Laboratorio de transcripción&quot;.
                </p>
            </div>
            <AdminTabs active="laboratorio" />
            <LabNav active="experimentos" />
            <TranscriptionLab />
        </div>
    );
}
