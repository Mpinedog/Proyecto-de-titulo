import { NextRequest, NextResponse } from "next/server";
import { describeProviderError } from "@/lib/pautaStructure";
import { requireLabAdmin, runExperimentOnFile } from "@/lib/transcriptionLabServer";

// 06-nov-2026: corre el experimento sobre un archivo (N transcripciones en
// paralelo) y guarda las corridas. El cliente llama una vez por archivo.

export const maxDuration = 300;

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const body = (await request.json().catch(() => null)) as { fileId?: unknown } | null;
    const fileId = typeof body?.fileId === "string" ? body.fileId : "";
    if (!fileId) return NextResponse.json({ success: false, error: "Falta el archivo." }, { status: 400 });
    try {
        const runs = await runExperimentOnFile(id, fileId, auth.session.id);
        return NextResponse.json({ success: true, runs });
    } catch (e) {
        return NextResponse.json({ success: false, error: describeProviderError(e) }, { status: 400 });
    }
}
