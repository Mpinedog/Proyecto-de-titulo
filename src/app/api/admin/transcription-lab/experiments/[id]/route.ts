import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: un experimento del laboratorio con todas sus corridas (texto
// incluido); renombrarlo o anotar notas; borrarlo con sus corridas.

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const experiment = await prisma.transcriptionLabExperiment.findUnique({
        where: { id },
        include: { runs: { orderBy: [{ fileName: "asc" }, { runIndex: "asc" }] } },
    });
    if (!experiment) return NextResponse.json({ success: false, error: "Experimento no encontrado." }, { status: 404 });
    return NextResponse.json({ success: true, experiment });
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const data: { label?: string; notes?: string | null } = {};
    if (typeof body?.label === "string" && body.label.trim()) data.label = body.label.trim().slice(0, 120);
    if (body && "notes" in body) data.notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 2000) : null;
    try {
        await prisma.transcriptionLabExperiment.update({ where: { id }, data });
        return NextResponse.json({ success: true });
    } catch {
        return NextResponse.json({ success: false, error: "Experimento no encontrado." }, { status: 404 });
    }
}

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    try {
        await prisma.transcriptionLabExperiment.delete({ where: { id } });
        return NextResponse.json({ success: true });
    } catch {
        return NextResponse.json({ success: false, error: "Experimento no encontrado." }, { status: 404 });
    }
}
