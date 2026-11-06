import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { QUICK_FOLDER, deleteUpload, parseUploadUrl } from "@/lib/storage";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: un examen de la corrección rápida. PATCH corrige a mano su
// transcripción (la próxima corrección en dos pasos la usa); DELETE lo borra con sus corridas.

type Params = { params: Promise<{ id: string; fileId: string }> };

export async function PATCH(request: NextRequest, context: Params) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id, fileId } = await context.params;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const transcription = typeof body?.transcription === "string" && body.transcription.trim() ? body.transcription : null;
    const result = await prisma.quickGradingFile.updateMany({
        where: { id: fileId, sessionId: id },
        data: transcription
            ? { transcription, transcriptionModel: "editada a mano", transcribedAt: new Date() }
            : { transcription: null, transcriptionModel: null, transcribedAt: null },
    });
    if (result.count === 0) return NextResponse.json({ success: false, error: "Examen no encontrado." }, { status: 404 });
    return NextResponse.json({ success: true });
}

export async function DELETE(_request: NextRequest, context: Params) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id, fileId } = await context.params;
    const file = await prisma.quickGradingFile.findFirst({ where: { id: fileId, sessionId: id } });
    if (!file) return NextResponse.json({ success: false, error: "Examen no encontrado." }, { status: 404 });
    await prisma.quickGradingFile.delete({ where: { id: fileId } });
    if (parseUploadUrl(file.fileUrl)?.folder === QUICK_FOLDER) await deleteUpload(file.fileUrl).catch(() => null);
    return NextResponse.json({ success: true });
}
