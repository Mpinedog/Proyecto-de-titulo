import { NextRequest, NextResponse } from "next/server";
import { ensureModelCatalog } from "@/lib/bedrockCatalog";
import { parseBedrockModelInput } from "@/lib/bedrockModelEdit";
import { BEDROCK_PREFIX } from "@/lib/models";
import { prisma } from "@/lib/prisma";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: editar o borrar la ficha de un modelo de Bedrock.

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: Params) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const current = await prisma.bedrockModel.findUnique({ where: { id } });
    if (!current) return NextResponse.json({ success: false, error: "Modelo no encontrado." }, { status: 404 });
    const parsed = parseBedrockModelInput(await request.json().catch(() => null), current.key);
    if ("error" in parsed) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    // Deshabilitar uno que usa la tabla de ruteo dejaría esas correcciones sin modelo.
    if (!parsed.data.enabled && current.enabled) {
        const used = await prisma.routingPolicy.findMany({ where: { model: `${BEDROCK_PREFIX}${current.key}` }, select: { label: true } });
        if (used.length) {
            return NextResponse.json({ success: false, error: `Lo usa la tabla de ruteo (${used.map((u) => u.label).join(", ")}): cambia esas rutas antes de deshabilitarlo.` }, { status: 409 });
        }
    }
    // Si cambia lo que se envía, la última prueba ya no vale.
    const changed = current.modelId !== parsed.data.modelId || current.region !== parsed.data.region;
    const model = await prisma.bedrockModel.update({
        where: { id },
        data: { ...parsed.data, ...(changed ? { lastTestAt: null, lastTestOk: null, lastTestMessage: null } : {}) },
    });
    await ensureModelCatalog(true);
    return NextResponse.json({ success: true, model });
}

export async function DELETE(_request: NextRequest, context: Params) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const current = await prisma.bedrockModel.findUnique({ where: { id } });
    if (!current) return NextResponse.json({ success: true });
    const used = await prisma.routingPolicy.findMany({ where: { model: `${BEDROCK_PREFIX}${current.key}` }, select: { label: true } });
    if (used.length) {
        return NextResponse.json({ success: false, error: `Lo usa la tabla de ruteo (${used.map((u) => u.label).join(", ")}): cambia esas rutas antes de borrarlo.` }, { status: 409 });
    }
    await prisma.bedrockModel.delete({ where: { id } });
    await ensureModelCatalog(true);
    return NextResponse.json({ success: true });
}
