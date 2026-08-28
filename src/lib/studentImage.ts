import { readFile } from "fs/promises";
import { join } from "path";
import type { StudentInput, StudentImageMediaType } from "@/lib/grader";

// 28-ago-2026: se saca el OCR de todos los flujos de corrección — la IA
// corrige mirando directamente el archivo del examen (bloque "image" o
// "document" del mensaje a Claude), no un texto transcrito. 30-ago-2026: se
// suma soporte de PDF (Claude lo procesa nativamente, página por página,
// incluso si es un PDF escaneado sin texto embebido). Este módulo resuelve
// el fileUrl guardado en Submission (p. ej. "/uploads/<evaluationId>/foto.jpg",
// ver src/app/api/upload/route.ts) al archivo real en disco y lo deja listo
// en base64 para pasarlo a gradeSubmission().
//
// Debe mantenerse en sync con StudentImageMediaType en src/lib/grader.ts.
const EXT_TO_IMAGE_MEDIA_TYPE: Record<string, StudentImageMediaType> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
};

/** true si el fileUrl apunta a un formato soportado para calificación directa (imagen o PDF). */
export function isGradableFileUrl(fileUrl: string | null | undefined): boolean {
    if (!fileUrl) return false;
    const ext = fileUrl.split(".").pop()?.toLowerCase() ?? "";
    return ext in EXT_TO_IMAGE_MEDIA_TYPE || ext === "pdf";
}

/**
 * Lee el archivo de una entrega desde public/uploads/... y lo devuelve
 * codificado en base64, listo para el bloque "image" o "document" de la API
 * de Claude (según el formato). Lanza un Error legible (para mostrar directo
 * al profesor) si el formato no está soportado o el archivo no se puede leer.
 */
export async function loadStudentInput(fileUrl: string): Promise<StudentInput> {
    const ext = fileUrl.split(".").pop()?.toLowerCase() ?? "";
    const absolutePath = join(process.cwd(), "public", fileUrl);

    if (ext === "pdf") {
        try {
            const bytes = await readFile(absolutePath);
            return { kind: "document", data: bytes.toString("base64") };
        } catch {
            throw new Error("No se pudo leer el archivo PDF de la entrega en el servidor.");
        }
    }

    const mediaType = EXT_TO_IMAGE_MEDIA_TYPE[ext];
    if (!mediaType) {
        throw new Error(
            `Este archivo (.${ext || "?"}) no se puede calificar directamente todavía — se soportan imágenes (JPG, PNG, WEBP, GIF) y PDF. Word no está soportado por ahora.`,
        );
    }

    try {
        const bytes = await readFile(absolutePath);
        return { kind: "image", mediaType, data: bytes.toString("base64") };
    } catch {
        throw new Error("No se pudo leer el archivo de la entrega en el servidor.");
    }
}
