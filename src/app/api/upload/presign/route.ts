import { NextRequest, NextResponse } from "next/server";
import { requireAssessmentAccess } from "@/lib/authz";
import {
    MAX_DIRECT_UPLOAD_BYTES,
    contentTypeFor,
    createDirectUpload,
    pautaFolder,
    submissionsFolder,
} from "@/lib/storage";
import { unsupportedFormatMessage } from "@/lib/uploadFormats";

// 10-oct-2026: URL firmada para subir una prueba o una pauta directo al bucket
// de S3 desde el navegador, sin pasar el archivo por la función (en Vercel el
// cuerpo de una request no puede pasar de 4,5 MB). Ver src/lib/storage.ts y
// src/lib/uploadClient.ts.
//
// Cuerpo: { evaluationId, kind: "submission" | "pauta", fileName, size }.
// Respuesta: { success, mode: "direct", uploadUrl, fileUrl, contentType } o,
// si el almacenamiento es local, { success, mode: "server" } y el cliente sube
// a través del servidor como antes.
export async function POST(request: NextRequest) {
    try {
        const body = await request.json().catch(() => null) as {
            evaluationId?: unknown; kind?: unknown; fileName?: unknown; size?: unknown;
        } | null;
        const evaluationId = String(body?.evaluationId ?? "").trim();
        const kind = body?.kind === "pauta" ? "pauta" : body?.kind === "submission" ? "submission" : null;
        const fileName = String(body?.fileName ?? "").trim();
        const size = Number(body?.size);

        if (!evaluationId || !kind || !fileName) {
            return NextResponse.json({ success: false, error: "Faltan datos del archivo" }, { status: 400 });
        }
        const auth = await requireAssessmentAccess(evaluationId);
        if (!auth.ok) return auth.response;

        if (!Number.isFinite(size) || size <= 0) {
            return NextResponse.json({ success: false, error: "Archivo vacío o ausente" }, { status: 400 });
        }
        if (size > MAX_DIRECT_UPLOAD_BYTES) {
            return NextResponse.json({ success: false, error: "El archivo pesa más de 50 MB" }, { status: 413 });
        }
        // 04-dic-2026: solo lo que el corrector lee (PDF e imágenes); Word ya no.
        const unsupported = unsupportedFormatMessage(fileName);
        if (unsupported || contentTypeFor(fileName) === "application/octet-stream") {
            return NextResponse.json({ success: false, error: unsupported ?? "Formato no soportado: sube un PDF o una imagen" }, { status: 415 });
        }

        const folder = kind === "pauta" ? pautaFolder(evaluationId) : submissionsFolder(evaluationId);
        const target = await createDirectUpload(folder, fileName, size);
        if (!target) return NextResponse.json({ success: true, mode: "server" });
        return NextResponse.json({ success: true, mode: "direct", ...target });
    } catch (e) {
        console.error("Presign error:", e);
        return NextResponse.json({ success: false, error: "No se pudo preparar la subida" }, { status: 500 });
    }
}
