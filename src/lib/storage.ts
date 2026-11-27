import { mkdir, readFile, rm, stat, writeFile } from "fs/promises";
import { join, resolve, sep } from "path";
import { randomUUID } from "crypto";
import {
    DeleteObjectCommand,
    DeleteObjectsCommand,
    GetObjectCommand,
    HeadObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

// 26-sep-2026: almacenamiento privado de las pruebas y pautas subidas.
//
// Antes se guardaban en public/uploads/, que Next.js sirve sin login: cualquiera
// con la URL descargaba un examen con nombre y RUT del alumno. Ahora solo se
// sirven a través de /api/files/..., que verifica sesión y permisos.
//
// La URL lógica que se guarda en la base no cambia: "/uploads/<carpeta>/<archivo>"
// (Submission.fileUrl, Assessment.rubricFileUrl, GradingVersion.*FileUrlUsed).
// next.config.ts reescribe /uploads/* hacia /api/files/*, así que los enlaces
// existentes siguen funcionando pero pasan por la verificación de permisos.
//
// Carpetas: "<assessmentId>" para las entregas y "rubric-<assessmentId>" para
// la pauta de esa evaluación.
//
// Dónde se guardan los archivos (STORAGE_DRIVER):
// - "local" (por defecto): disco, en STORAGE_DIR (por defecto <proyecto>/storage/uploads).
// - "s3": bucket privado de Amazon S3 (S3_BUCKET, AWS_REGION y las credenciales
//   AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY). La clave de cada objeto es
//   "uploads/<carpeta>/<archivo>". El bucket nunca se expone: /api/files lee el
//   objeto y lo entrega después de verificar permisos.
//
// 10-oct-2026: subida directa a S3. En Vercel una función no acepta cuerpos de
// más de 4,5 MB, y un examen escaneado de varias páginas los supera. Con
// STORAGE_DRIVER=s3 el navegador pide una URL firmada (createDirectUpload, vía
// /api/upload/presign) y sube el archivo directo al bucket; el servidor solo
// recibe la URL lógica y verifica que el objeto exista (uploadExists). Con
// "local" se sigue subiendo a través del servidor. El bucket necesita CORS que
// permita PUT desde el dominio de la app (ver docs/deploy-vercel.md).

export const UPLOADS_URL_PREFIX = "/uploads/";

// Un segmento válido: sin separadores, sin "..", sin caracteres raros. Evita
// que una URL manipulada lea o escriba fuera de su carpeta.
const SEGMENT = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const ID = /^[a-zA-Z0-9-]+$/;

const CONTENT_TYPES: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
};

function isValidSegment(value: string): boolean {
    return SEGMENT.test(value) && !value.includes("..");
}

export function contentTypeFor(fileName: string): string {
    const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
    return CONTENT_TYPES[ext] ?? "application/octet-stream";
}

export function submissionsFolder(assessmentId: string): string {
    return assessmentId;
}

export function pautaFolder(assessmentId: string): string {
    return `rubric-${assessmentId}`;
}

// 06-nov-2026: exámenes subidos al laboratorio de transcripción (solo ADMIN,
// sin evaluación). /api/files solo los entrega al ADMIN.
export const LAB_FOLDER = "lab-transcripcion";
// 06-nov-2026: pautas y exámenes de la corrección rápida (/admin/correccion-rapida, solo ADMIN).
export const QUICK_FOLDER = "correccion-rapida";

/** Id de la evaluación dueña de una carpeta ("<id>" o "rubric-<id>"), o null. */
export function assessmentIdFromFolder(folder: string): string | null {
    const id = folder.startsWith("rubric-") ? folder.slice("rubric-".length) : folder;
    return ID.test(id) ? id : null;
}

/** Descompone "/uploads/<carpeta>/<archivo>"; null si no tiene exactamente esa forma. */
export function parseUploadUrl(url: string): { folder: string; name: string } | null {
    if (!url.startsWith(UPLOADS_URL_PREFIX)) return null;
    const parts = url.slice(UPLOADS_URL_PREFIX.length).split("/");
    if (parts.length !== 2) return null;
    const [folder, name] = parts;
    if (!isValidSegment(folder) || !isValidSegment(name)) return null;
    return { folder, name };
}

// ─── Implementaciones ────────────────────────────────────────────────────────

interface StorageDriver {
    put(folder: string, name: string, bytes: Buffer): Promise<void>;
    get(folder: string, name: string): Promise<Buffer>;
    exists(folder: string, name: string): Promise<boolean>;
    deleteFolder(folder: string): Promise<void>;
    deleteFile(folder: string, name: string): Promise<void>;
    /** Solo S3: URL firmada para que el navegador suba el archivo directo. */
    presignPut?(folder: string, name: string, contentType: string, size: number): Promise<string>;
}

function localDriver(): StorageDriver {
    const root = resolve(process.env.STORAGE_DIR ?? join(process.cwd(), "storage", "uploads"));
    const absolutePath = (folder: string, name?: string) => {
        const target = name ? resolve(root, folder, name) : resolve(root, folder);
        if (!target.startsWith(root + sep)) throw new Error("Ruta de archivo inválida");
        return target;
    };
    return {
        async put(folder, name, bytes) {
            await mkdir(absolutePath(folder), { recursive: true });
            await writeFile(absolutePath(folder, name), bytes);
        },
        get: (folder, name) => readFile(absolutePath(folder, name)),
        async exists(folder, name) {
            try {
                return (await stat(absolutePath(folder, name))).isFile();
            } catch {
                return false;
            }
        },
        async deleteFolder(folder) {
            await rm(absolutePath(folder), { recursive: true, force: true });
        },
        async deleteFile(folder, name) {
            await rm(absolutePath(folder, name), { force: true });
        },
    };
}

function s3Driver(): StorageDriver {
    const bucket = process.env.S3_BUCKET;
    if (!bucket) throw new Error("STORAGE_DRIVER=s3 requiere S3_BUCKET (ver .env.example).");
    // Región y credenciales se leen de AWS_REGION / AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY.
    const client = new S3Client({});
    const key = (folder: string, name: string) => `uploads/${folder}/${name}`;
    return {
        async put(folder, name, bytes) {
            await client.send(new PutObjectCommand({
                Bucket: bucket,
                Key: key(folder, name),
                Body: bytes,
                ContentType: contentTypeFor(name),
                ServerSideEncryption: "AES256",
            }));
        },
        async get(folder, name) {
            const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key(folder, name) }));
            if (!object.Body) throw new Error("Objeto vacío");
            return Buffer.from(await object.Body.transformToByteArray());
        },
        async exists(folder, name) {
            try {
                await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key(folder, name) }));
                return true;
            } catch {
                return false;
            }
        },
        // Sin ServerSideEncryption: S3 cifra todo objeto nuevo con SSE-S3 por
        // defecto, y así el navegador no tiene que mandar ese header. Content-Type
        // y Content-Length quedan firmados: la subida falla si no calzan.
        presignPut(folder, name, contentType, size) {
            return getSignedUrl(
                client,
                new PutObjectCommand({ Bucket: bucket, Key: key(folder, name), ContentType: contentType, ContentLength: size }),
                { expiresIn: 600 },
            );
        },
        async deleteFile(folder, name) {
            await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key(folder, name) }));
        },
        async deleteFolder(folder) {
            const prefix = `uploads/${folder}/`;
            let token: string | undefined;
            do {
                const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
                const objects = (page.Contents ?? []).flatMap((o) => (o.Key ? [{ Key: o.Key }] : []));
                if (objects.length > 0) {
                    await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: objects } }));
                }
                token = page.IsTruncated ? page.NextContinuationToken : undefined;
            } while (token);
        },
    };
}

let driver: StorageDriver | null = null;

function getDriver(): StorageDriver {
    if (!driver) driver = process.env.STORAGE_DRIVER === "s3" ? s3Driver() : localDriver();
    return driver;
}

// ─── API pública ─────────────────────────────────────────────────────────────

/**
 * Guarda un archivo subido y devuelve su URL lógica. El nombre lleva un
 * prefijo único: dos archivos con el mismo nombre original no se pisan.
 */
export async function saveUpload(folder: string, originalName: string, bytes: Buffer): Promise<string> {
    if (!isValidSegment(folder)) throw new Error("Carpeta de destino inválida");
    const name = uniqueName(originalName);
    await getDriver().put(folder, name, bytes);
    return `${UPLOADS_URL_PREFIX}${folder}/${name}`;
}

function uniqueName(originalName: string): string {
    return `${Date.now()}-${randomUUID().slice(0, 8)}-${safeUploadName(originalName)}`;
}

/**
 * Nombre original apto para guardar: solo letras, dígitos, ".", "-" y "_".
 * 27-nov-2026: también colapsa los puntos seguidos. «Ana Pérez G..pdf»
 * se guardaba con «..» y parseUploadUrl (que rechaza «..» para que nadie salga
 * de su carpeta) lo daba por inválido después de haberlo subido.
 */
export function safeUploadName(originalName: string): string {
    return originalName
        .replace(/[^a-zA-Z0-9.\-_]/g, "_")
        .replace(/\.{2,}/g, ".")
        .replace(/^[._-]+/, "") || "archivo";
}

/** Tamaño máximo de un archivo subido directo al bucket. */
export const MAX_DIRECT_UPLOAD_BYTES = 50 * 1024 * 1024;

/**
 * Prepara una subida directa desde el navegador (solo STORAGE_DRIVER=s3).
 * Devuelve null si el almacenamiento no la soporta: el cliente debe subir el
 * archivo a través del servidor (/api/upload o rubric/extract con formData).
 */
export async function createDirectUpload(
    folder: string,
    originalName: string,
    size: number,
): Promise<{ uploadUrl: string; fileUrl: string; contentType: string } | null> {
    if (!isValidSegment(folder)) throw new Error("Carpeta de destino inválida");
    const driver = getDriver();
    if (!driver.presignPut) return null;
    const name = uniqueName(originalName);
    const contentType = contentTypeFor(name);
    const uploadUrl = await driver.presignPut(folder, name, contentType, size);
    return { uploadUrl, fileUrl: `${UPLOADS_URL_PREFIX}${folder}/${name}`, contentType };
}

/** True si la URL lógica apunta a un archivo que existe en el almacenamiento. */
export async function uploadExists(url: string): Promise<boolean> {
    const parsed = parseUploadUrl(url);
    if (!parsed) return false;
    return getDriver().exists(parsed.folder, parsed.name);
}

/** Lee un archivo a partir de su URL lógica. Lanza si la URL no es válida o el archivo no existe. */
export async function readUpload(url: string): Promise<Buffer> {
    const parsed = parseUploadUrl(url);
    if (!parsed) throw new Error("Ruta de archivo inválida");
    return getDriver().get(parsed.folder, parsed.name);
}

/** Borra un archivo a partir de su URL lógica. No falla si no existe. */
export async function deleteUpload(url: string): Promise<void> {
    const parsed = parseUploadUrl(url);
    if (!parsed) return;
    await getDriver().deleteFile(parsed.folder, parsed.name);
}

/** Borra carpetas completas (p. ej. al eliminar una evaluación). No falla si no existen. */
export async function deleteUploadFolders(folders: string[]): Promise<void> {
    for (const folder of folders) {
        if (!isValidSegment(folder)) continue;
        await getDriver().deleteFolder(folder);
    }
}
