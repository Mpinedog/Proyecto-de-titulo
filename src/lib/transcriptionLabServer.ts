import type Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { getSession, type SessionUser } from "./auth";
import type { StudentInput } from "./grader";
import { runLlm } from "./llmRun";
import { ensureModelCatalog } from "./bedrockCatalog";

import { estimateCostUsd, scannedExamError } from "./models";
import { describeProviderError } from "./pautaStructure";
import { prisma } from "./prisma";
import { loadStudentInput } from "./studentImage";
import { redactPersonalData } from "./transcriber";

// 06-nov-2026: lado servidor del laboratorio de transcripción (solo ADMIN).

export async function requireLabAdmin(): Promise<{ ok: true; session: SessionUser } | { ok: false; response: NextResponse }> {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") {
        return { ok: false, response: NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 }) };
    }
    return { ok: true, session };
}

export function fileBlock(input: StudentInput): Anthropic.ContentBlockParam {
    return input.kind === "image"
        ? { type: "image", source: { type: "base64", media_type: input.mediaType, data: input.data } }
        : { type: "document", source: { type: "base64", media_type: "application/pdf", data: input.data } };
}

export const MAX_RUNS_PER_FILE = 5;

/**
 * Corre las N transcripciones de un archivo con la configuración del
 * experimento, en paralelo, y guarda cada corrida (también las fallidas).
 */
export async function runExperimentOnFile(experimentId: string, fileId: string, professorId: string) {
    const experiment = await prisma.transcriptionLabExperiment.findUnique({ where: { id: experimentId } });
    if (!experiment) throw new Error("Experimento no encontrado");
    const file = await prisma.transcriptionLabFile.findUnique({ where: { id: fileId } });
    if (!file) throw new Error("Archivo no encontrado");

    const content: Anthropic.ContentBlockParam[] = [];
    if (experiment.pautaFileId) {
        const pauta = await prisma.transcriptionLabFile.findUnique({ where: { id: experiment.pautaFileId } });
        if (!pauta) throw new Error("La pauta del experimento ya no existe");
        content.push(
            { type: "text", text: "Pauta de la evaluación (solo para reconocer las preguntas; no la copies):" },
            fileBlock(await loadStudentInput(pauta.fileUrl)),
            { type: "text", text: "Examen del alumno:" },
        );
    }
    const examInput = await loadStudentInput(file.fileUrl);
    await ensureModelCatalog();
    const scanError = scannedExamError(experiment.model, examInput.kind);
    if (scanError) throw new Error(scanError);
    content.push(fileBlock(examInput), { type: "text", text: experiment.prompt });

    const already = await prisma.transcriptionLabRun.count({ where: { experimentId, fileId } });
    const results = await Promise.allSettled(
        Array.from({ length: experiment.runsPerFile }, () =>
            runLlm({
                agentRole: "Laboratorio",
                model: experiment.model,
                temperature: experiment.temperature,
                maxTokens: experiment.maxTokens,
                ...(experiment.highResolution ? { mediaResolution: "high" as const } : {}),
                minimalThinking: experiment.minimalThinking,
                system: experiment.system,
                userPrompt: experiment.prompt,
                content,
                professorId,
            }),
        ),
    );

    const rows = results.map((r, i) => {
        const base = { experimentId, fileId, fileName: file.name, runIndex: already + i + 1 };
        if (r.status === "rejected") {
            return { ...base, status: "error", errorMessage: describeProviderError(r.reason) };
        }
        const run = r.value;
        const usage = {
            promptTokens: run.promptTokens,
            completionTokens: run.completionTokens,
            cacheCreationTokens: run.cacheCreationTokens,
            cacheReadTokens: run.cacheReadTokens,
        };
        return {
            ...base,
            status: run.truncated ? "truncado" : "ok",
            errorMessage: run.truncated ? "La transcripción se cortó al llegar al máximo de tokens." : null,
            // Mismo filtro que las transcripciones de las correcciones: sin RUT ni líneas de nombre.
            text: redactPersonalData(run.text.trim()),
            truncated: !!run.truncated,
            modelUsed: run.modelUsed,
            traceId: run.traceId,
            promptTokens: run.promptTokens,
            completionTokens: run.completionTokens,
            cacheReadTokens: run.cacheReadTokens,
            costUsd: estimateCostUsd(run.modelUsed, usage),
            seconds: run.executionTimeMs / 1000,
        };
    });
    await prisma.transcriptionLabRun.createMany({ data: rows });
    return prisma.transcriptionLabRun.findMany({ where: { experimentId, fileId }, orderBy: { runIndex: "asc" } });
}
