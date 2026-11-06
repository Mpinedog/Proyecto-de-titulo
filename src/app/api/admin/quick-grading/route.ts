import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PROVIDERS, catalogModels } from "@/lib/models";
import { getRoutingPolicies } from "@/lib/routingPolicies";
import { readQuickPauta } from "@/lib/quickGradingServer";
import { receiveQuickUpload } from "@/lib/quickGradingUpload";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: corrección rápida (solo ADMIN): el pipeline de corrección sin
// curso ni evaluación (ver src/lib/quickGradingServer.ts).
//
//   GET  → sesiones (con totales), asignaturas de la tabla de ruteo y modelos
//   POST → nueva sesión a partir de la pauta: { action: "presign" } para la URL
//          firmada, después { action: "register", fileUrl, name, size } (o
//          multipart { file }); lee la pauta con el Agente de pauta.

export const maxDuration = 300;

export async function GET() {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const [sessions, policies] = await Promise.all([
        prisma.quickGradingSession.findMany({
            orderBy: { createdAt: "desc" },
            select: {
                id: true, title: true, pautaName: true, subject: true, createdAt: true,
                pautaPromptTokens: true, pautaCompletionTokens: true, pautaCostUsd: true,
                _count: { select: { files: true } },
                runs: { select: { status: true, costUsd: true, transcribePromptTokens: true, transcribeCompletionTokens: true, gradePromptTokens: true, gradeCompletionTokens: true } },
            },
        }),
        getRoutingPolicies(),
    ]);
    return NextResponse.json({
        success: true,
        subjects: policies.map((p) => ({ subject: p.subject, label: p.label, model: p.model, twoStep: p.twoStep, tools: p.tools })),
        models: catalogModels().filter((m) => m.generation === "actual").map((m) => ({
            id: m.id,
            label: m.label,
            provider: PROVIDERS[m.provider].label,
            available: !!process.env[PROVIDERS[m.provider].envKey]?.trim(),
        })),
        sessions: sessions.map(({ runs, _count, ...s }) => ({
            ...s,
            files: _count.files,
            runs: runs.length,
            failed: runs.filter((r) => r.status !== "ok").length,
            promptTokens: s.pautaPromptTokens + runs.reduce((n, r) => n + r.transcribePromptTokens + r.gradePromptTokens, 0),
            completionTokens: s.pautaCompletionTokens + runs.reduce((n, r) => n + r.transcribeCompletionTokens + r.gradeCompletionTokens, 0),
            costUsd: (s.pautaCostUsd ?? 0) + runs.reduce((n, r) => n + (r.costUsd ?? 0), 0),
        })),
    });
}

export async function POST(request: NextRequest) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const upload = await receiveQuickUpload(request);
    if (upload instanceof NextResponse) return upload;

    const title = typeof upload.fields.title === "string" && upload.fields.title.trim()
        ? upload.fields.title.trim().slice(0, 120)
        : upload.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 120);
    const created = await prisma.quickGradingSession.create({
        data: { title, pautaName: upload.name, pautaFileUrl: upload.fileUrl, createdById: auth.session.id },
    });
    const session = await readQuickPauta(created.id, auth.session.id);
    return NextResponse.json({ success: true, session: { id: session.id } });
}
