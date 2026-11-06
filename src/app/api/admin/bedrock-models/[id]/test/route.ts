import { NextRequest, NextResponse } from "next/server";
import { ensureModelCatalog } from "@/lib/bedrockCatalog";
import { probeBedrockModel } from "@/lib/bedrockProbe";
import { prisma } from "@/lib/prisma";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: "Probar" un modelo de Bedrock (texto, imagen y PDF de muestra).
// Llama al modelo de verdad: cuesta unas pocas decenas de tokens.

export const maxDuration = 120;

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: NextRequest, context: Params) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const row = await prisma.bedrockModel.findUnique({ where: { id } });
    if (!row) return NextResponse.json({ success: false, error: "Modelo no encontrado." }, { status: 404 });
    if (!row.enabled) return NextResponse.json({ success: false, error: "El modelo está deshabilitado: habilítalo para probarlo." }, { status: 400 });
    if (!process.env.BEDROCK_API_KEY?.trim()) return NextResponse.json({ success: false, error: "Falta BEDROCK_API_KEY en el entorno." }, { status: 400 });

    await ensureModelCatalog(true);
    const steps = await probeBedrockModel(row, auth.session.id);
    const ok = steps.every((s) => s.ok);
    const message = steps.map((s) => `${s.name}: ${s.ok ? "bien" : s.detail}`).join(" · ").slice(0, 1000);
    await prisma.bedrockModel.update({ where: { id }, data: { lastTestAt: new Date(), lastTestOk: ok, lastTestMessage: message } });
    return NextResponse.json({ success: true, ok, steps });
}
