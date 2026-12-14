import { NextRequest, NextResponse } from "next/server";
import { requireAssessmentAccess } from "@/lib/authz";
import { unsupportedFormatMessage } from "@/lib/uploadFormats";
import { saveUpload, submissionsFolder } from "@/lib/storage";

// Sube el archivo de una entrega (prueba escaneada) a la carpeta de su
// evaluación. 26-sep-2026: se exige que la evaluación sea del profesor y el
// archivo se guarda en almacenamiento privado (src/lib/storage.ts), ya no en
// public/uploads/. El nombre lleva un prefijo único para que dos archivos con
// el mismo nombre (p. ej. dos "Documento.pdf") no se sobrescriban.
export async function POST(request: NextRequest) {
    try {
        const formData = await request.formData();
        const file = formData.get("file") as File | null;
        const evaluationId = formData.get("evaluationId")?.toString() ?? "";

        if (!evaluationId) {
            return NextResponse.json({ success: false, error: "Falta la evaluación de destino" }, { status: 400 });
        }
        const auth = await requireAssessmentAccess(evaluationId);
        if (!auth.ok) return auth.response;

        if (!file || file.size === 0) {
            return NextResponse.json({ success: false, error: "Archivo vacío o ausente" }, { status: 400 });
        }

        const unsupported = unsupportedFormatMessage(file.name);
        if (unsupported) return NextResponse.json({ success: false, error: unsupported }, { status: 415 });

        const url = await saveUpload(submissionsFolder(evaluationId), file.name, Buffer.from(await file.arrayBuffer()));
        return NextResponse.json({ success: true, url });
    } catch (e) {
        console.error("Upload error:", e);
        return NextResponse.json({ success: false, error: "Error al guardar el archivo" }, { status: 500 });
    }
}
