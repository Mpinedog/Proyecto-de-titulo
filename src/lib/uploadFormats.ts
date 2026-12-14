// 04-dic-2026: formatos que el corrector puede leer (PDF e imágenes), en un solo
// lugar para el navegador y el servidor. Hasta hoy los formularios aceptaban
// Word (.doc/.docx) y la subida lo guardaba, pero ni el Agente de pauta ni el
// Grader pueden leerlo (studentImage.ts): la pauta de Word de Antropología
// Médica quedó subida sin preguntas y había que descubrir por qué. Convertir
// Word a PDF en el servidor no es viable en Vercel (no hay Word ni LibreOffice),
// así que ahora se rechaza al subir, con la instrucción para exportarlo a PDF.
//
// Debe calzar con EXT_TO_IMAGE_MEDIA_TYPE de studentImage.ts (más "pdf").

export const GRADABLE_EXTENSIONS = ["pdf", "jpg", "jpeg", "png", "webp", "gif"] as const;

/** Para el atributo accept de los <input type="file"> de pautas y exámenes. */
export const GRADABLE_ACCEPT = GRADABLE_EXTENSIONS.map((e) => `.${e}`).join(",");

function extensionOf(name: string): string {
    const base = name.split(/[?#]/)[0];
    const dot = base.lastIndexOf(".");
    return dot >= 0 ? base.slice(dot + 1).toLowerCase() : "";
}

/** true si el nombre o la URL del archivo es un PDF o una imagen que el corrector lee. */
export function isGradableFileName(name: string | null | undefined): boolean {
    if (!name) return false;
    return (GRADABLE_EXTENSIONS as readonly string[]).includes(extensionOf(name));
}

/** Mensaje para el profesor si el archivo no se puede corregir, o null si está bien. */
export function unsupportedFormatMessage(fileName: string): string | null {
    if (isGradableFileName(fileName)) return null;
    const ext = extensionOf(fileName);
    if (ext === "doc" || ext === "docx") {
        return "Los archivos de Word no se pueden leer para corregir. En Word, usa Archivo → Guardar como (o Exportar) → PDF y sube ese PDF.";
    }
    return `Este formato${ext ? ` (.${ext})` : ""} no se puede leer para corregir: sube un PDF o una imagen (JPG, PNG, WEBP o GIF).`;
}
