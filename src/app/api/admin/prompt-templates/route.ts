import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseTemplateBody } from "@/lib/promptTemplates";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: biblioteca de prompts (solo ADMIN). kind "correccion" = system
// + instrucciones del Grader; kind "transcripcion" = system + prompt del Agente
// de Ingesta. Los usa la corrección rápida para cargar y guardar variantes.

export async function GET(request: NextRequest) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const kind = request.nextUrl.searchParams.get("kind");
    const templates = await prisma.promptTemplate.findMany({
        where: kind ? { kind } : undefined,
        orderBy: { updatedAt: "desc" },
    });
    return NextResponse.json({ success: true, templates });
}

export async function POST(request: NextRequest) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const parsed = parseTemplateBody((await request.json().catch(() => null)) as Record<string, unknown> | null);
    if ("error" in parsed) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    const template = await prisma.promptTemplate.create({ data: { ...parsed.data, createdById: auth.session.id } });
    return NextResponse.json({ success: true, template });
}
