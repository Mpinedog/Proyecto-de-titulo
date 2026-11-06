import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PROVIDERS, getModel } from "@/lib/models";
import { ensureModelCatalog } from "@/lib/bedrockCatalog";
import { TRANSCRIBE_PROMPT, TRANSCRIBE_SYSTEM } from "@/lib/transcriber";
import { MAX_RUNS_PER_FILE, requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: crea un experimento del laboratorio (la configuración); las
// corridas se hacen después, un archivo por request (experiments/[id]/run),
// para que una tanda de varios exámenes no choque con el tiempo máximo de la función.

const MAX_PROMPT_CHARS = 20_000;

export async function POST(request: NextRequest) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;

    const system = typeof body?.system === "string" ? body.system.trim() : "";
    const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) return NextResponse.json({ success: false, error: "El prompt no puede quedar vacío." }, { status: 400 });
    if (prompt.length > MAX_PROMPT_CHARS || system.length > MAX_PROMPT_CHARS) {
        return NextResponse.json({ success: false, error: `El prompt no puede pasar de ${MAX_PROMPT_CHARS} caracteres.` }, { status: 400 });
    }
    await ensureModelCatalog();
    const model = getModel(typeof body?.model === "string" ? body.model : "");
    if (!model) return NextResponse.json({ success: false, error: "Modelo desconocido." }, { status: 400 });
    if (!process.env[PROVIDERS[model.provider].envKey]?.trim()) {
        return NextResponse.json({ success: false, error: `Falta la clave de ${PROVIDERS[model.provider].label}.` }, { status: 400 });
    }
    const rawTemp = body?.temperature;
    const temperature = rawTemp === null || rawTemp === undefined || rawTemp === "" ? null : Number(rawTemp);
    if (temperature !== null && (!Number.isFinite(temperature) || temperature < 0 || temperature > 2)) {
        return NextResponse.json({ success: false, error: "La temperatura va de 0 a 2." }, { status: 400 });
    }
    const pautaFileId = typeof body?.pautaFileId === "string" && body.pautaFileId ? body.pautaFileId : null;
    if (pautaFileId && !(await prisma.transcriptionLabFile.findUnique({ where: { id: pautaFileId }, select: { id: true } }))) {
        return NextResponse.json({ success: false, error: "La pauta elegida no existe." }, { status: 400 });
    }

    const count = await prisma.transcriptionLabExperiment.count();
    const promptIsDefault = prompt === TRANSCRIBE_PROMPT.trim() && system === TRANSCRIBE_SYSTEM.trim();
    const label = typeof body?.label === "string" && body.label.trim()
        ? body.label.trim().slice(0, 120)
        : `Exp. ${count + 1} · ${model.label}${promptIsDefault ? "" : " · prompt editado"}`;

    const experiment = await prisma.transcriptionLabExperiment.create({
        data: {
            label,
            notes: typeof body?.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 2000) : null,
            model: model.id,
            system,
            prompt,
            temperature,
            maxTokens: Math.min(32000, Math.max(1000, Math.floor(Number(body?.maxTokens) || 16000))),
            highResolution: body?.highResolution === true,
            minimalThinking: body?.minimalThinking === true,
            runsPerFile: Math.min(MAX_RUNS_PER_FILE, Math.max(1, Math.floor(Number(body?.runsPerFile) || 1))),
            pautaFileId,
            promptIsDefault,
            createdById: auth.session.id,
        },
    });
    return NextResponse.json({ success: true, experiment });
}
