import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseTemplateBody } from "@/lib/promptTemplates";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: actualizar (sobrescribir) o borrar un prompt guardado.

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: Params) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const parsed = parseTemplateBody((await request.json().catch(() => null)) as Record<string, unknown> | null);
    if ("error" in parsed) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    try {
        const template = await prisma.promptTemplate.update({ where: { id }, data: parsed.data });
        return NextResponse.json({ success: true, template });
    } catch {
        return NextResponse.json({ success: false, error: "Prompt no encontrado." }, { status: 404 });
    }
}

export async function DELETE(_request: NextRequest, context: Params) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    await prisma.promptTemplate.deleteMany({ where: { id } });
    return NextResponse.json({ success: true });
}
