import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { receiveQuickUpload } from "@/lib/quickGradingUpload";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: sube un examen a la sesión de corrección rápida
// ({ action: "presign" } → PUT al bucket → { action: "register" }, o multipart).

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    if (!(await prisma.quickGradingSession.findUnique({ where: { id }, select: { id: true } }))) {
        return NextResponse.json({ success: false, error: "Sesión no encontrada." }, { status: 404 });
    }
    const upload = await receiveQuickUpload(request);
    if (upload instanceof NextResponse) return upload;
    const file = await prisma.quickGradingFile.create({
        data: { sessionId: id, name: upload.name, fileUrl: upload.fileUrl, sizeBytes: upload.size },
    });
    return NextResponse.json({ success: true, file });
}
