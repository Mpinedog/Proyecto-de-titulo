import { NextResponse } from "next/server";
import { ensureModelCatalog } from "@/lib/bedrockCatalog";
import { prisma } from "@/lib/prisma";
import { getModel } from "@/lib/models";
import { fileMetrics, summarizeExperiment } from "@/lib/transcriptionLab";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: resultados del laboratorio de transcripción. Todos los
// experimentos en orden cronológico con su resumen y las métricas de cada
// archivo, sin los textos, para ver la evolución y comparar modelos y prompts
// (/admin/laboratorio/resultados). Las métricas usan la referencia y los valores
// esperados actuales de cada archivo, igual que la pantalla del laboratorio.

export async function GET() {
    // 06-nov-2026: nombres y precios de los modelos de Bedrock (están en la base).
    await ensureModelCatalog();
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;

    const [files, experiments] = await Promise.all([
        prisma.transcriptionLabFile.findMany({ select: { id: true, referenceText: true, expectedValues: true } }),
        prisma.transcriptionLabExperiment.findMany({
            orderBy: { createdAt: "asc" },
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
    ]);

    return NextResponse.json({
        success: true,
        experiments: experiments.map(({ runs, ...full }, i) => {
            const { system, prompt, ...e } = full;
            const s = summarizeExperiment(runs, files);
            return {
                ...e,
                systemChars: system.length,
                number: i + 1,
                modelLabel: getModel(e.model)?.label ?? e.model,
                promptChars: prompt.length,
                withPauta: !!e.pautaFileId,
                summary: { ...s, files: undefined },
                files: s.files.map(fileMetrics).sort((a, b) => a.fileName.localeCompare(b.fileName, "es")),
            };
        }),
    });
}
