import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
    LAB_FOLDER,
    MAX_DIRECT_UPLOAD_BYTES,
    contentTypeFor,
    createDirectUpload,
    parseUploadUrl,
    saveUpload,
    uploadExists,
} from "@/lib/storage";
import { isGradableFileUrl } from "@/lib/studentImage";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: archivos del laboratorio de transcripción. Se suben como las
// pruebas (src/lib/uploadClient.ts): con S3, URL firmada y el navegador sube
// directo al bucket; con almacenamiento local, multipart a través del servidor.
//
// POST JSON { action: "presign", fileName, size }            → { mode: "direct", uploadUrl, fileUrl, contentType } | { mode: "server" }
// POST JSON { action: "register", fileUrl, name, size, kind } → registra un archivo ya subido al bucket
// POST JSON { action: "import", submissionIds }              → copia entregas existentes (mismo archivo, sin volver a subirlo)
// POST multipart { file, kind }                               → sube a través del servidor

const MAX_SERVER_BYTES = 4 * 1024 * 1024;

function kindOf(value: unknown): "examen" | "pauta" {
    return value === "pauta" ? "pauta" : "examen";
}

function checkFile(name: string, size: number): string | null {
    if (!name) return "Falta el nombre del archivo.";
    if (!Number.isFinite(size) || size <= 0) return "Archivo vacío.";
    if (size > MAX_DIRECT_UPLOAD_BYTES) return "El archivo pesa más de 50 MB.";
    const type = contentTypeFor(name);
    if (type === "application/octet-stream") return "Formato no soportado: sube un PDF o una imagen.";
    return null;
}

export async function POST(request: NextRequest) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;

    if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
        const form = await request.formData();
        const file = form.get("file");
        if (!(file instanceof File)) return NextResponse.json({ success: false, error: "Falta el archivo." }, { status: 400 });
        const error = checkFile(file.name, file.size) ?? (file.size > MAX_SERVER_BYTES ? "El archivo es muy grande para subirlo a través del servidor." : null);
        if (error) return NextResponse.json({ success: false, error }, { status: 400 });
        const fileUrl = await saveUpload(LAB_FOLDER, file.name, Buffer.from(await file.arrayBuffer()));
        const created = await prisma.transcriptionLabFile.create({
            data: { name: file.name, fileUrl, sizeBytes: file.size, kind: kindOf(form.get("kind")), uploadedById: auth.session.id },
        });
        return NextResponse.json({ success: true, file: created });
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const action = body?.action;

    if (action === "presign") {
        const name = String(body?.fileName ?? "").trim();
        const size = Number(body?.size);
        const error = checkFile(name, size);
        if (error) return NextResponse.json({ success: false, error }, { status: 400 });
        const target = await createDirectUpload(LAB_FOLDER, name, size);
        return NextResponse.json(target ? { success: true, mode: "direct", ...target } : { success: true, mode: "server" });
    }

    if (action === "register") {
        const fileUrl = String(body?.fileUrl ?? "");
        const name = String(body?.name ?? "").trim().slice(0, 200);
        const parsed = parseUploadUrl(fileUrl);
        if (!parsed || parsed.folder !== LAB_FOLDER) return NextResponse.json({ success: false, error: "Ruta de archivo inválida." }, { status: 400 });
        if (!(await uploadExists(fileUrl))) return NextResponse.json({ success: false, error: "El archivo no llegó al almacenamiento." }, { status: 400 });
        const size = Number(body?.size);
        const created = await prisma.transcriptionLabFile.create({
            data: {
                name: name || parsed.name,
                fileUrl,
                sizeBytes: Number.isFinite(size) ? Math.round(size) : null,
                kind: kindOf(body?.kind),
                uploadedById: auth.session.id,
            },
        });
        return NextResponse.json({ success: true, file: created });
    }

    if (action === "import") {
        const ids = Array.isArray(body?.submissionIds) ? body.submissionIds.filter((x): x is string => typeof x === "string").slice(0, 100) : [];
        if (ids.length === 0) return NextResponse.json({ success: false, error: "Elige al menos una entrega." }, { status: 400 });
        const [submissions, existing] = await Promise.all([
            prisma.submission.findMany({
                where: { id: { in: ids }, fileUrl: { not: null } },
                select: {
                    id: true, fileUrl: true, transcription: true, transcriptionFileUrl: true,
                    student: { select: { name: true } }, assessment: { select: { title: true } },
                },
            }),
            prisma.transcriptionLabFile.findMany({ where: { sourceSubmissionId: { in: ids } }, select: { sourceSubmissionId: true } }),
        ]);
        const skip = new Set(existing.map((e) => e.sourceSubmissionId));
        const toCreate = submissions.filter((s) => !skip.has(s.id) && isGradableFileUrl(s.fileUrl));
        await prisma.transcriptionLabFile.createMany({
            data: toCreate.map((s) => ({
                name: `${s.assessment.title} · ${s.student.name}`.slice(0, 200),
                fileUrl: s.fileUrl!,
                kind: "examen",
                // La transcripción guardada (quizá corregida por el profesor) sirve de referencia inicial.
                referenceText: s.transcription && s.transcriptionFileUrl === s.fileUrl ? s.transcription : null,
                sourceSubmissionId: s.id,
                uploadedById: auth.session.id,
            })),
        });
        return NextResponse.json({ success: true, imported: toCreate.length, skipped: ids.length - toCreate.length });
    }

    return NextResponse.json({ success: false, error: "Acción desconocida." }, { status: 400 });
}
