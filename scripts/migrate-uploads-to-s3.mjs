// Sube al bucket S3 los archivos que hoy están en el almacenamiento local
// (storage/uploads/<carpeta>/<archivo>), con la misma clave que usa
// src/lib/storage.ts ("uploads/<carpeta>/<archivo>"). No borra nada local:
// después de verificar que la app lee bien desde S3, la carpeta local se puede
// borrar a mano.
//
// Uso (desde sa/, con S3_BUCKET, AWS_REGION y las credenciales en .env):
//   node --env-file=.env scripts/migrate-uploads-to-s3.mjs            # simulación, no sube nada
//   node --env-file=.env scripts/migrate-uploads-to-s3.mjs --subir    # sube de verdad

import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

const CONTENT_TYPES = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
};

const upload = process.argv.includes("--subir");
const bucket = process.env.S3_BUCKET;
if (!bucket) {
    console.error("Falta S3_BUCKET en el entorno (ver .env.example).");
    process.exit(1);
}

const root = resolve(process.env.STORAGE_DIR ?? join(process.cwd(), "storage", "uploads"));
const client = new S3Client({});

async function exists(key) {
    try {
        await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return true;
    } catch (e) {
        if (e?.$metadata?.httpStatusCode === 404) return false;
        throw e;
    }
}

let uploaded = 0;
let skipped = 0;
for (const folder of await readdir(root)) {
    for (const name of await readdir(join(root, folder))) {
        const key = `uploads/${folder}/${name}`;
        if (await exists(key)) {
            console.log(`ya estaba   ${key}`);
            skipped++;
            continue;
        }
        if (!upload) {
            console.log(`se subiría  ${key}`);
            continue;
        }
        const ext = name.split(".").pop()?.toLowerCase() ?? "";
        await client.send(new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: await readFile(join(root, folder, name)),
            ContentType: CONTENT_TYPES[ext] ?? "application/octet-stream",
            ServerSideEncryption: "AES256",
        }));
        console.log(`subido      ${key}`);
        uploaded++;
    }
}

console.log(upload
    ? `\nListo: ${uploaded} subidos, ${skipped} ya estaban en el bucket.`
    : `\nSimulación: nada se subió (${skipped} ya estaban). Usa --subir para subir de verdad.`);
