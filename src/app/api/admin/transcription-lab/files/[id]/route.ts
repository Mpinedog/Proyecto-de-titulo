import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { LAB_FOLDER, deleteUpload, parseUploadUrl } from "@/lib/storage";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: editar (nombre, tipo, referencia, valores esperados) o borrar un
// archivo del laboratorio. Al borrar, las corridas que lo usaron se conservan
// con su nombre; el archivo se borra del almacenamiento solo si se subió al
// laboratorio (los importados son el archivo de una entrega).

const MAX_TEXT = 100_000;

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;

    const data: { name?: string; kind?: string; referenceText?: string | null; expectedValues?: string | null } = {};
    if (typeof body?.name === "string" && body.name.trim()) data.name = body.name.trim().slice(0, 200);
    if (body?.kind === "examen" || body?.kind === "pauta") data.kind = body.kind;
    for (const key of ["referenceText", "expectedValues"] as const) {
        if (key in (body ?? {})) {
            const v = body?.[key];
            if (v !== null && typeof v !== "string") return NextResponse.json({ success: false, error: "Valor inválido." }, { status: 400 });
            if (typeof v === "string" && v.length > MAX_TEXT) return NextResponse.json({ success: false, error: "Texto demasiado largo." }, { status: 400 });
            data[key] = typeof v === "string" && v.trim() ? v : null;
        }
    }
    try {
        const file = await prisma.transcriptionLabFile.update({ where: { id }, data });
        return NextResponse.json({ success: true, file });
    } catch {
        return NextResponse.json({ success: false, error: "Archivo no encontrado." }, { status: 404 });
    }
}

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const file = await prisma.transcriptionLabFile.findUnique({ where: { id } });
    if (!file) return NextResponse.json({ success: false, error: "Archivo no encontrado." }, { status: 404 });

    await prisma.transcriptionLabFile.delete({ where: { id } });
    if (!file.sourceSubmissionId && parseUploadUrl(file.fileUrl)?.folder === LAB_FOLDER) {
        try {
            await deleteUpload(file.fileUrl);
        } catch (e) {
            console.error("[laboratorio] no se pudo borrar el archivo del almacenamiento", e);
        }
    }
    return NextResponse.json({ success: true });
}
