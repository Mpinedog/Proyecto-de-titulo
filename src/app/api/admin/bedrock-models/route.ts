import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_BEDROCK_REGION, ensureModelCatalog } from "@/lib/bedrockCatalog";
import { parseBedrockModelInput } from "@/lib/bedrockModelEdit";
import { BEDROCK_PREFIX, MODELS, PROVIDERS, pricingAt, supportsToolLoop } from "@/lib/models";
import { prisma } from "@/lib/prisma";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: catálogo de modelos de Amazon Bedrock (/admin/modelos, solo
// ADMIN). GET también devuelve los modelos fijos (models.ts) para ver el
// catálogo completo en un solo lugar, y dónde se usa cada modelo de Bedrock.

export async function GET() {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const [rows, policies] = await Promise.all([
        prisma.bedrockModel.findMany({ orderBy: { label: "asc" } }),
        prisma.routingPolicy.findMany({ select: { model: true, label: true } }),
    ]);
    return NextResponse.json({
        success: true,
        hasKey: !!process.env.BEDROCK_API_KEY?.trim(),
        defaultRegion: process.env.BEDROCK_REGION?.trim() || DEFAULT_BEDROCK_REGION,
        models: rows.map((r) => ({
            ...r,
            appId: `${BEDROCK_PREFIX}${r.key}`,
            usedBy: policies.filter((p) => p.model === `${BEDROCK_PREFIX}${r.key}`).map((p) => p.label),
        })),
        builtIn: MODELS.map((m) => ({
            id: m.id,
            label: m.label,
            provider: PROVIDERS[m.provider].label,
            generation: m.generation,
            preview: !!m.preview,
            available: !!process.env[PROVIDERS[m.provider].envKey]?.trim(),
            pricing: pricingAt(m),
            supportsTemperature: m.supportsTemperature,
            tools: supportsToolLoop(m.id),
            usedBy: policies.filter((p) => p.model === m.id).map((p) => p.label),
        })),
    });
}

export async function POST(request: NextRequest) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const parsed = parseBedrockModelInput(await request.json().catch(() => null));
    if ("error" in parsed) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    if (await prisma.bedrockModel.findUnique({ where: { key: parsed.data.key } })) {
        return NextResponse.json({ success: false, error: `Ya hay un modelo con la clave "${parsed.data.key}".` }, { status: 409 });
    }
    const model = await prisma.bedrockModel.create({ data: { ...parsed.data, createdById: auth.session.id } });
    await ensureModelCatalog(true);
    return NextResponse.json({ success: true, model });
}
