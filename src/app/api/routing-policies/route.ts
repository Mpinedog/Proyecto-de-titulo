import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { isAdmin, requireStaff } from "@/lib/authz";
import { PROVIDERS, catalogModels, modelLabel, pricingAt, supportsToolLoop, type Provider } from "@/lib/models";
import { ensureModelCatalog } from "@/lib/bedrockCatalog";
import { prisma } from "@/lib/prisma";
import { parsePolicyInput } from "@/lib/routingPolicyEdit";
import { defaultPolicyValues, getRoutingPolicies, isDefaultSubject } from "@/lib/routingPolicies";

// 27-sep-2026: tabla de ruteo del Agente Router (una política por
// asignatura), para el selector de asignatura de la evaluación y la vista de
// la ruta en la consola. 06-nov-2026: el ADMIN también la edita desde
// Configuración (POST acá, PATCH/DELETE en [id]); GET agrega para él el uso de
// cada fila, los valores de fábrica y el catálogo de modelos.
export async function GET() {
    const auth = await requireStaff();
    if (!auth.ok) return auth.response;

    try {
        const policies = await getRoutingPolicies();
        const admin = isAdmin(auth.session);
        const usage = admin
            ? new Map((await prisma.assessment.groupBy({ by: ["subjectCategory"], _count: { _all: true } })).map((g) => [g.subjectCategory, g._count._all]))
            : null;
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
                ...(admin ? { assessments: usage?.get(p.subject) ?? 0, isDefault: isDefaultSubject(p.subject), defaults: defaultPolicyValues(p.subject) } : {}),
            })),
            ...(admin
                ? {
                      // Modelos actuales y los que ya usa alguna fila, con lo que acepta cada uno.
                      models: catalogModels().filter((m) => m.generation === "actual" || policies.some((p) => p.model === m.id)).map((m) => ({
                          id: m.id,
                          label: m.label,
                          provider: m.provider,
                          providerLabel: PROVIDERS[m.provider].label,
                          available: !!process.env[PROVIDERS[m.provider].envKey]?.trim(),
                          supportsTemperature: m.supportsTemperature,
                          efforts: m.efforts,
                          preview: !!m.preview,
                          pricing: pricingAt(m),
                          toolsCapable: supportsToolLoop(m.id),
                      })),
                  }
                : {}),
        });
    } catch (e) {
        console.error("GET /api/routing-policies", e);
        return NextResponse.json({ success: false, error: "Error al obtener la tabla de ruteo" }, { status: 500 });
    }
}

/** Crea una ruta nueva (solo ADMIN). */
export async function POST(request: NextRequest) {
    const auth = await requireStaff();
    if (!auth.ok) return auth.response;
    if (!isAdmin(auth.session)) return NextResponse.json({ success: false, error: "Solo un administrador puede cambiar la tabla de ruteo." }, { status: 403 });
    await ensureModelCatalog();
    const parsed = parsePolicyInput(await request.json().catch(() => null));
    if ("error" in parsed) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    if (await prisma.routingPolicy.findUnique({ where: { subject: parsed.data.subject } })) {
        return NextResponse.json({ success: false, error: `Ya existe una ruta con la clave "${parsed.data.subject}".` }, { status: 409 });
    }
    const policy = await prisma.routingPolicy.create({ data: { ...parsed.data, source: "manual" } });
    await logActivity({ userId: auth.session.id, action: "admin.routing_updated", details: { subject: policy.subject, model: policy.model, twoStep: policy.twoStep, change: "creada" } });
    return NextResponse.json({ success: true, policy, warnings: parsed.warnings });
}
