import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/authz";
import { PROVIDERS, modelLabel, type Provider } from "@/lib/models";
import { getRoutingPolicies } from "@/lib/routingPolicies";

// 27-sep-2026: tabla de ruteo del Agente Router (una política por
// asignatura), para el selector de asignatura de la evaluación y la vista de
// la ruta en la consola. Solo lectura: las políticas se ajustan con el
// benchmark (P2), no desde la app.
export async function GET() {
    const auth = await requireStaff();
    if (!auth.ok) return auth.response;

    try {
        const policies = await getRoutingPolicies();
        // Solo si cada proveedor tiene clave, nunca la clave: la interfaz
        // deshabilita los modelos que no se podrían usar.
        const providerKeys = Object.fromEntries(
            (Object.keys(PROVIDERS) as Provider[]).map((p) => [p, !!process.env[PROVIDERS[p].envKey]?.trim()]),
        );
        return NextResponse.json({
            success: true,
            providerKeys,
            policies: policies.map((p) => ({
                id: p.id,
                subject: p.subject,
                label: p.label,
                model: p.model,
                modelLabel: modelLabel(p.model),
                thinking: p.thinking,
                effort: p.effort,
                temperature: p.temperature,
                guidance: p.guidance,
                twoStep: p.twoStep,
                tools: p.tools,
                source: p.source,
                notes: p.notes,
                updatedAt: p.updatedAt,
            })),
        });
    } catch {
        return NextResponse.json({ success: false, error: "Error al obtener la tabla de ruteo" }, { status: 500 });
    }
}
