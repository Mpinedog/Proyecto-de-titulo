import { mkdir, readFile, rm, writeFile } from "fs/promises";
import { join, resolve, sep } from "path";
import { randomUUID } from "crypto";
import {
    DeleteObjectsCommand,
    GetObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    S3Client,
} from "@aws-sdk/client-s3";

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
    deleteFolder(folder: string): Promise<void>;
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
        async deleteFolder(folder) {
            await rm(absolutePath(folder), { recursive: true, force: true });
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
    const safeOriginal = originalName.replace(/[^a-zA-Z0-9.\-_]/g, "_").replace(/^[._-]+/, "") || "archivo";
    const name = `${Date.now()}-${randomUUID().slice(0, 8)}-${safeOriginal}`;
    await getDriver().put(folder, name, bytes);
    return `${UPLOADS_URL_PREFIX}${folder}/${name}`;
}

/** Lee un archivo a partir de su URL lógica. Lanza si la URL no es válida o el archivo no existe. */
export async function readUpload(url: string): Promise<Buffer> {
    const parsed = parseUploadUrl(url);
    if (!parsed) throw new Error("Ruta de archivo inválida");
    return getDriver().get(parsed.folder, parsed.name);
}

/** Borra carpetas completas (p. ej. al eliminar una evaluación). No falla si no existen. */
export async function deleteUploadFolders(folders: string[]): Promise<void> {
    for (const folder of folders) {
        if (!isValidSegment(folder)) continue;
        await getDriver().deleteFolder(folder);
    }
}
