import { NextRequest, NextResponse } from "next/server";
import { ensureModelCatalog } from "@/lib/bedrockCatalog";
import { prisma } from "@/lib/prisma";
import { requireStaff, isAdmin } from "@/lib/authz";
import { estimateCostUsd, getModel } from "@/lib/models";
import { buildWhere, parseFilters } from "@/app/(panel)/admin/executions";

// 27-sep-2026: exporta el registro de ejecuciones (con los mismos filtros de
// la pestaña "Ejecuciones") a CSV, para analizar costos y resultados fuera de
// la app (benchmark, capítulo de Resultados). Sin nombres de alumnos ni
// prompts: solo identificadores, parámetros, tokens, costo y tiempo.

function csvCell(v: unknown): string {
    if (v == null) return "";
    const s = String(v);
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(request: NextRequest) {
    // 06-nov-2026: nombres y precios de los modelos de Bedrock (están en la base).
    await ensureModelCatalog();
    const auth = await requireStaff();
    if (!auth.ok) return auth.response;
    if (!isAdmin(auth.session)) return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });

    const filters = parseFilters(Object.fromEntries(request.nextUrl.searchParams.entries()));
    const rows = await prisma.evaluationTrace.findMany({
        where: buildWhere(filters),
        orderBy: { createdAt: "asc" },
        select: {
            id: true,
            createdAt: true,
            agentRole: true,
            status: true,
            errorMessage: true,
            modelUsed: true,
            thinkingMode: true,
            effort: true,
            temperature: true,
            maxTokens: true,
            notes: true,
            professorId: true,
            assessmentId: true,
            submissionId: true,
            gradingId: true,
            gradingVersionId: true,
            promptTokens: true,
            completionTokens: true,
            cacheCreationTokens: true,
            cacheReadTokens: true,
            executionTimeMs: true,
            routingPolicy: { select: { subject: true } },
            gradingVersion: { select: { versionNumber: true, grade: true, totalScore: true } },
        },
    });

    const header = [
        "id", "fecha", "agente", "estado", "error", "modelo", "proveedor", "asignatura",
        "razonamiento", "esfuerzo", "temperatura", "max_tokens", "notas",
        "profesor_id", "evaluacion_id", "entrega_id", "correccion_id", "version",
        "nota_version", "puntaje_version",
        "tokens_entrada", "tokens_cache_escritura", "tokens_cache_lectura", "tokens_salida",
        "costo_usd", "tiempo_ms",
    ];
    const lines = [header.join(",")];
    for (const t of rows) {
        const isRouter = t.agentRole === "Router";
        const cost = isRouter ? 0 : estimateCostUsd(t.modelUsed, t);
        lines.push([
            t.id, t.createdAt.toISOString(), t.agentRole, t.status, t.errorMessage, t.modelUsed,
            getModel(t.modelUsed)?.provider ?? "", t.routingPolicy?.subject ?? "",
            t.thinkingMode, t.effort, t.temperature, t.maxTokens, t.notes,
            t.professorId, t.assessmentId, t.submissionId, t.gradingId, t.gradingVersion?.versionNumber,
            t.gradingVersion?.grade != null ? Number(t.gradingVersion.grade) : null,
            t.gradingVersion?.totalScore != null ? Number(t.gradingVersion.totalScore) : null,
            t.promptTokens, t.cacheCreationTokens, t.cacheReadTokens, t.completionTokens,
            cost != null ? cost.toFixed(6) : "", t.executionTimeMs,
        ].map(csvCell).join(","));
    }

    const stamp = new Date().toISOString().slice(0, 10);
    // BOM para que Excel abra bien los acentos.
    return new NextResponse("﻿" + lines.join("\n"), {
        headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="ejecuciones-${stamp}.csv"`,
            "Cache-Control": "private, no-store",
        },
    });
}
