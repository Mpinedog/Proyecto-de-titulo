import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PROVIDERS, TRANSCRIBE_MODEL, catalogModels } from "@/lib/models";
import { ensureModelCatalog } from "@/lib/bedrockCatalog";
import { isGradableFileUrl } from "@/lib/studentImage";
import { TRANSCRIBE_PROMPT, TRANSCRIBE_SYSTEM } from "@/lib/transcriber";
import { summarizeExperiment } from "@/lib/transcriptionLab";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 05-nov-2026: laboratorio de transcripción (solo ADMIN). Corre el Agente de
// Ingesta con un prompt, modelo y parámetros editables, sin tocar ninguna
// entrega. Cada llamada queda en el registro de ejecuciones con el rol
// "Laboratorio", atribuida a quien la corre (experimentos acordados el 4-nov, D32).
//
// 06-nov-2026: los exámenes se suben directo al laboratorio (varios a la vez,
// sin evaluación ni alumno) o se importan desde una entrega, y cada experimento
// queda guardado en la base con sus corridas.
//
//   GET → prompt de producción, modelos, archivos del laboratorio, experimentos
//         (con su resumen) y entregas que se pueden importar
//   files/…        → subir, importar, editar referencia, borrar
//   experiments/…  → crear, correr por archivo, ver, renombrar, borrar

export async function GET() {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    await ensureModelCatalog();

    const [files, experiments, assessments] = await Promise.all([
        prisma.transcriptionLabFile.findMany({ orderBy: { createdAt: "desc" } }),
        prisma.transcriptionLabExperiment.findMany({
            orderBy: { createdAt: "desc" },
            include: {
                runs: {
                    select: {
                        id: true, fileId: true, fileName: true, runIndex: true, status: true, errorMessage: true, text: true,
                        truncated: true, modelUsed: true, promptTokens: true, completionTokens: true, cacheReadTokens: true,
                        costUsd: true, seconds: true,
                    },
                },
            },
        }),
        prisma.assessment.findMany({
            where: { submissions: { some: { fileUrl: { not: null } } } },
            orderBy: { title: "asc" },
            select: {
                id: true,
                title: true,
                course: { select: { name: true } },
                submissions: {
                    where: { fileUrl: { not: null } },
                    orderBy: { submittedAt: "asc" },
                    select: { id: true, fileUrl: true, student: { select: { name: true } } },
                },
            },
        }),
    ]);

    const fileRefs = files.map((f) => ({ id: f.id, referenceText: f.referenceText, expectedValues: f.expectedValues }));
    const importedFrom = new Set(files.map((f) => f.sourceSubmissionId).filter(Boolean));

    return NextResponse.json({
        success: true,
        defaults: { system: TRANSCRIBE_SYSTEM, prompt: TRANSCRIBE_PROMPT, model: process.env.TRANSCRIBE_MODEL?.trim() || TRANSCRIBE_MODEL },
        models: catalogModels().filter((m) => m.generation === "actual" || m.id === TRANSCRIBE_MODEL).map((m) => ({
            id: m.id,
            label: m.label,
            provider: PROVIDERS[m.provider].label,
            available: !!process.env[PROVIDERS[m.provider].envKey]?.trim(),
        })),
        files: files.map((f) => ({
            id: f.id,
            name: f.name,
            fileUrl: f.fileUrl,
            sizeBytes: f.sizeBytes,
            kind: f.kind,
            referenceText: f.referenceText,
            expectedValues: f.expectedValues,
            imported: !!f.sourceSubmissionId,
            createdAt: f.createdAt,
        })),
        experiments: experiments.map(({ runs, ...e }) => {
            const s = summarizeExperiment(runs, fileRefs);
            return {
                ...e,
                fileCount: s.files.length,
                summary: { ...s, files: undefined },
            };
        }),
        importable: assessments.map((a) => ({
            id: a.id,
            title: a.title,
            course: a.course.name,
            submissions: a.submissions
                .filter((s) => isGradableFileUrl(s.fileUrl))
                .map((s) => ({ id: s.id, student: s.student.name, imported: importedFrom.has(s.id) })),
        })),
    });
}
