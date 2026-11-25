import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { courseAccess } from "@/lib/authz";
import { UPLOADS_URL_PREFIX, assessmentIdFromFolder, contentTypeFor, parseUploadUrl, readUpload } from "@/lib/storage";

// 26-sep-2026: única puerta de entrada a las pruebas y pautas subidas (ver
// src/lib/storage.ts). next.config.ts reescribe /uploads/* hacia acá.
// - Profesor: solo archivos de evaluaciones de sus cursos (o con acceso). ADMIN: todos.
// - Alumno: solo el archivo de su propia entrega.

export async function GET(
    _request: NextRequest,
    context: { params: Promise<{ path: string[] }> },
) {
    const { path } = await context.params;
    const url = UPLOADS_URL_PREFIX + path.join("/");
    const parsed = parseUploadUrl(url);
    if (!parsed) return NextResponse.json({ error: "Archivo no encontrado" }, { status: 404 });

    const session = await getSession();
    if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

    if (session.role === "STUDENT") {
        const own = await prisma.submission.findFirst({
            where: { studentId: session.id, fileUrl: url },
            select: { id: true },
        });
        if (!own) return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    } else if (session.role !== "ADMIN") {
        const assessmentId = assessmentIdFromFolder(parsed.folder);
        const assessment = assessmentId
            ? await prisma.assessment.findUnique({
                  where: { id: assessmentId },
                  select: { course: { select: { professorId: true, collaborators: { select: { userId: true } } } } },
              })
            : null;
        if (!assessment) return NextResponse.json({ error: "Archivo no encontrado" }, { status: 404 });
        const { professorId, collaborators } = assessment.course;
        if (!courseAccess(session, { professorId, collaboratorIds: collaborators.map((c) => c.userId) })) {
            return NextResponse.json({ error: "No autorizado" }, { status: 403 });
        }
    }

    let bytes: Buffer;
    try {
        bytes = await readUpload(url);
    } catch {
        return NextResponse.json({ error: "Archivo no encontrado" }, { status: 404 });
    }

    const contentType = contentTypeFor(parsed.name);
    const disposition = contentType === "application/octet-stream" ? "attachment" : "inline";

    return new NextResponse(new Uint8Array(bytes), {
        headers: {
            "Content-Type": contentType,
            "Content-Disposition": `${disposition}; filename="${parsed.name}"`,
            // 27-sep-2026: antes "no-store", así que cada vista volvía a bajar
            // el PDF desde S3 (varios MB en un examen escaneado). Cada subida
            // tiene nombre único (src/lib/storage.ts), así que el contenido de
            // una URL no cambia: el navegador puede guardarlo un rato.
            // "private": solo el navegador del usuario, nunca un caché compartido.
            "Cache-Control": "private, max-age=600",
            "X-Content-Type-Options": "nosniff",
        },
    });
}
