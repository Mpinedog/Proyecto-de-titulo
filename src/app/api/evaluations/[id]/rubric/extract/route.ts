import { NextRequest, NextResponse } from "next/server";
import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

// 30-ago-2026: corrección holística — se sacó la extracción automática de
// criterios (pdf-parse + pautaExtractor.ts, ver docs/grading-conventions-skill/
// SKILL.md §10 y memoria del proyecto sa-grading-logic.md). Ahora este
// endpoint solo sube/reemplaza el archivo de la pauta y lo deja como
// `rubricFileUrl` de la evaluación — la IA la lee directo (adjunta como
// imagen o PDF) al momento de corregir, no se pre-procesa en una lista de
// criterios aparte. Se mantiene el mismo path/nombre de endpoint para no
// romper a los callers existentes (pestaña "Rúbrica" y consola de auditoría).
// pautaExtractor.ts queda sin uso (código muerto, igual que openclaw.ts).
export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
    }

    try {
        const { id } = await context.params;

        const assessment = await prisma.assessment.findUnique({
            where: { id },
            include: { course: { select: { professorId: true } } },
        });
        if (!assessment) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }
        if (session.role !== "ADMIN" && session.id !== assessment.course.professorId) {
            return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
        }

        const formData = await request.formData();
        const file = formData.get("file") as File | null;
        if (!file || file.size === 0) {
            return NextResponse.json({ success: false, error: "Archivo vacío o ausente" }, { status: 400 });
        }

        const uploadDir = join(process.cwd(), "public", "uploads", `rubric-${id}`);
        await mkdir(uploadDir, { recursive: true });
        const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, "_");
        const filePath = join(uploadDir, safeName);
        const bytes = Buffer.from(await file.arrayBuffer());
        await writeFile(filePath, bytes);
        const rubricFileUrl = `/uploads/rubric-${id}/${safeName}`;

        await prisma.assessment.update({ where: { id }, data: { rubricFileUrl } });

        return NextResponse.json({ success: true, rubricFileUrl });
    } catch (error) {
        const message = error instanceof Error ? error.message : "Error al subir la pauta";
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
