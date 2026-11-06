import { NextRequest, NextResponse } from "next/server";
import { MAX_DIRECT_UPLOAD_BYTES, QUICK_FOLDER, contentTypeFor, createDirectUpload, parseUploadUrl, saveUpload, uploadExists } from "./storage";

// 06-nov-2026: subida de pautas y exámenes de la corrección rápida, igual que
// las pruebas (uploadClient.ts): con S3, URL firmada y el navegador sube directo
// al bucket; si no se puede, multipart a través del servidor (máx. 4 MB).

const MAX_SERVER_BYTES = 4 * 1024 * 1024;

function checkFile(name: string, size: number): string | null {
    if (!name) return "Falta el nombre del archivo.";
    if (!Number.isFinite(size) || size <= 0) return "Archivo vacío.";
    if (size > MAX_DIRECT_UPLOAD_BYTES) return "El archivo pesa más de 50 MB.";
    if (contentTypeFor(name) === "application/octet-stream") return "Formato no soportado: sube un PDF o una imagen.";
    return null;
}

export type ReceivedUpload = { fileUrl: string; name: string; size: number | null; fields: Record<string, unknown> };

/**
 * Lee una subida: multipart (la guarda), JSON { action: "presign" } (responde la
 * URL firmada) o JSON { action: "register", fileUrl } (verifica que llegó).
 * Devuelve el archivo ya guardado o la respuesta que hay que mandar.
 */
export async function receiveQuickUpload(request: NextRequest): Promise<ReceivedUpload | NextResponse> {
    const bad = (error: string) => NextResponse.json({ success: false, error }, { status: 400 });

    if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
        const form = await request.formData();
        const file = form.get("file");
        if (!(file instanceof File)) return bad("Falta el archivo.");
        const error = checkFile(file.name, file.size) ?? (file.size > MAX_SERVER_BYTES ? "El archivo es muy grande para subirlo a través del servidor." : null);
        if (error) return bad(error);
        const fileUrl = await saveUpload(QUICK_FOLDER, file.name, Buffer.from(await file.arrayBuffer()));
        const fields = Object.fromEntries([...form.entries()].filter(([k]) => k !== "file"));
        return { fileUrl, name: file.name, size: file.size, fields };
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (body?.action === "presign") {
        const name = String(body.fileName ?? "").trim();
        const size = Number(body.size);
        const error = checkFile(name, size);
        if (error) return bad(error);
        const target = await createDirectUpload(QUICK_FOLDER, name, size);
        return NextResponse.json(target ? { success: true, mode: "direct", ...target } : { success: true, mode: "server" });
    }
    if (body?.action === "register") {
        const fileUrl = String(body.fileUrl ?? "");
        const parsed = parseUploadUrl(fileUrl);
        if (!parsed || parsed.folder !== QUICK_FOLDER) return bad("Ruta de archivo inválida.");
        if (!(await uploadExists(fileUrl))) return bad("El archivo no llegó al almacenamiento.");
        const size = Number(body.size);
        const name = String(body.name ?? "").trim().slice(0, 200) || parsed.name;
        return { fileUrl, name, size: Number.isFinite(size) ? Math.round(size) : null, fields: body };
    }
    return bad("Acción desconocida.");
}
