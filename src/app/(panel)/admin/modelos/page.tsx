import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { ModelsLab } from "./ModelsLab";

// 06-nov-2026: catálogo de modelos (solo ADMIN). Los de Anthropic, OpenAI y
// Google están fijos en src/lib/models.ts; los de Amazon Bedrock se agregan acá
// y quedan disponibles en el laboratorio, la corrección rápida y la tabla de ruteo.

export default async function ModelsPage() {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") redirect("/inicio");

    return (
        <div className="container-fluid px-0">
            <div className="mb-3">
                <h1 className="h2 fw-bold mb-1">Modelos (Amazon Bedrock)</h1>
                <p className="text-secondary mb-0">
                    Agrega modelos de Bedrock, pruébalos con un clic y úsalos en el laboratorio de transcripción, la corrección rápida y la tabla de ruteo, sin tocar código ni terminal.
                </p>
            </div>
            <ModelsLab />
        </div>
    );
}
