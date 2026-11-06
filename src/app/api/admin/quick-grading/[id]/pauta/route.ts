import { NextRequest, NextResponse } from "next/server";
import { readQuickPauta } from "@/lib/quickGradingServer";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: vuelve a leer la pauta de la sesión con el Agente de pauta
// (reemplaza las preguntas; una asignatura fijada a mano se mantiene).

export const maxDuration = 300;

export async function POST(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    try {
        const session = await readQuickPauta(id, auth.session.id);
        return NextResponse.json({ success: true, pautaError: session.pautaError });
    } catch (e) {
        return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "No se pudo leer la pauta." }, { status: 400 });
    }
}
