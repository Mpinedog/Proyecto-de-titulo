// 10-oct-2026: subida de pruebas y pautas desde el navegador.
//
// En Vercel una función no acepta cuerpos de más de 4,5 MB, y un examen
// escaneado de varias páginas los supera. Por eso, con STORAGE_DRIVER=s3, el
// archivo se sube directo al bucket con una URL firmada (/api/upload/presign)
// y al servidor solo le llega la URL lógica. Con almacenamiento local, o si la
// subida directa falla (p. ej. el bucket sin CORS), se sube a través del
// servidor como antes.
//
// Ambas funciones devuelven un Response con el mismo JSON que respondían
// /api/upload y /api/evaluations/[id]/rubric/extract, para que los callers lo
// lean igual que siempre.

import { unsupportedFormatMessage } from "./uploadFormats";

type UploadKind = "submission" | "pauta";

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function tooLarge(): Response {
    return jsonResponse({
        success: false,
        error: "El archivo es demasiado grande para subirlo a través del servidor y la subida directa al almacenamiento falló (revisa el CORS del bucket de S3).",
    }, 413);
}

/** URL lógica del archivo ya subido al bucket, null si hay que subirlo por el servidor, o un Response de error. */
async function directUpload(file: File, evaluationId: string, kind: UploadKind): Promise<string | null | Response> {
    const res = await fetch("/api/upload/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ evaluationId, kind, fileName: file.name, size: file.size }),
    });
    const data = await res.json().catch(() => null) as {
        success?: boolean; mode?: string; uploadUrl?: string; fileUrl?: string; contentType?: string; error?: string;
    } | null;
    if (!res.ok || !data?.success) {
        return jsonResponse({ success: false, error: data?.error ?? `No se pudo preparar la subida (${res.status})` }, res.status || 500);
    }
    if (data.mode !== "direct" || !data.uploadUrl || !data.fileUrl) return null;

    try {
        const put = await fetch(data.uploadUrl, {
            method: "PUT",
            headers: { "Content-Type": data.contentType ?? file.type },
            body: file,
        });
        if (!put.ok) throw new Error(`S3 respondió ${put.status}`);
        return data.fileUrl;
    } catch (e) {
        console.warn("La subida directa a S3 falló; se intenta a través del servidor. Revisa el CORS del bucket.", e);
        return null;
    }
}

/** Sube la prueba escaneada de una entrega. Responde { success, url } como /api/upload. */
export async function uploadSubmissionFile(file: File, evaluationId: string): Promise<Response> {
    const unsupported = unsupportedFormatMessage(file.name);
    if (unsupported) return jsonResponse({ success: false, error: unsupported }, 415);
    const direct = await directUpload(file, evaluationId, "submission");
    if (direct instanceof Response) return direct;
    if (direct) return jsonResponse({ success: true, url: direct });

    const form = new FormData();
    form.append("file", file);
    form.append("evaluationId", evaluationId);
    const res = await fetch("/api/upload", { method: "POST", body: form });
    return res.status === 413 ? tooLarge() : res;
}

/** Sube la pauta y dispara el Agente de pauta. Responde lo mismo que rubric/extract. */
export async function uploadPautaFile(file: File, evaluationId: string): Promise<Response> {
    const endpoint = `/api/evaluations/${evaluationId}/rubric/extract`;
    const unsupported = unsupportedFormatMessage(file.name);
    if (unsupported) return jsonResponse({ success: false, error: unsupported }, 415);
    const direct = await directUpload(file, evaluationId, "pauta");
    if (direct instanceof Response) return direct;
    if (direct) {
        return fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fileUrl: direct }),
        });
    }

    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(endpoint, { method: "POST", body: fd });
    return res.status === 413 ? tooLarge() : res;
}
