import { NextRequest, NextResponse } from "next/server";
import { gradeQuickFile } from "@/lib/quickGradingServer";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: corrige un examen de la corrección rápida con la configuración
// actual de la sesión ({ retranscribe: true } pide una transcripción nueva). El
// cliente llama una vez por examen, así una tanda no choca con el tiempo máximo.

export const maxDuration = 300;

export async function POST(request: NextRequest, context: { params: Promise<{ id: string; fileId: string }> }) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id, fileId } = await context.params;
    const body = (await request.json().catch(() => null)) as { retranscribe?: unknown } | null;
    try {
        const run = await gradeQuickFile(id, fileId, { retranscribe: body?.retranscribe === true }, auth.session.id);
        return NextResponse.json({ success: true, run });
    } catch (e) {
        return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "No se pudo corregir." }, { status: 400 });
    }
}
