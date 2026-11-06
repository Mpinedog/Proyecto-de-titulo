import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getModel, modelLabel } from "@/lib/models";
import { maxTotal, parseCriteria } from "@/lib/quickGrading";
import { GRADER_CLOSING_TEXT, GRADER_INSTRUCTIONS_TEMPLATE, GRADER_SYSTEM_TEMPLATE, GRADER_VARIABLES, TRANSCRIPTION_HEADER } from "@/lib/grader";
import { quickPromptPreview, quickRoute } from "@/lib/quickGradingServer";
import { getRoutingPolicies } from "@/lib/routingPolicies";
import { QUICK_FOLDER, deleteUpload, parseUploadUrl } from "@/lib/storage";
import { TRANSCRIBE_PROMPT, TRANSCRIBE_SYSTEM, transcribeModel } from "@/lib/transcriber";
import { requireLabAdmin } from "@/lib/transcriptionLabServer";

// 06-nov-2026: una sesión de corrección rápida: GET con sus exámenes, corridas
// y la ruta que usaría ahora; PATCH preguntas y configuración; DELETE con sus archivos.

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: Params) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const session = await prisma.quickGradingSession.findUnique({
        where: { id },
        include: {
            files: { orderBy: { createdAt: "asc" }, include: { runs: { orderBy: { createdAt: "desc" } } } },
        },
    });
    if (!session) return NextResponse.json({ success: false, error: "Sesión no encontrada." }, { status: 404 });

    let route = null;
    let routeError = null;
    let preview = null;
    try {
        const d = await quickRoute(session);
        route = {
            subject: d.subject,
            subjectLabel: d.subjectLabel,
            model: d.model,
            modelLabel: modelLabel(d.model),
            thinking: d.thinking,
            effort: d.effort,
            temperature: d.temperature,
            twoStep: d.twoStep,
            tools: d.tools,
            reasoning: d.reasoning,
            transcribeModel: d.twoStep ? modelLabel(transcribeModel(session.transcribeModelOverride)) : null,
        };
        preview = quickPromptPreview(session, d);
    } catch (e) {
        routeError = e instanceof Error ? e.message : "No se pudo calcular la ruta.";
    }
    const criteria = parseCriteria(session.criteria);
    return NextResponse.json({
        success: true,
        session: { ...session, criteria, maxScore: maxTotal(criteria), pautaModelLabel: session.pautaModel ? modelLabel(session.pautaModel) : null },
        route,
        routeError,
        preview,
        // Los prompts de producción, para "volver al por defecto" y comparar.
        defaults: {
            graderSystem: GRADER_SYSTEM_TEMPLATE,
            graderInstructions: GRADER_INSTRUCTIONS_TEMPLATE,
            transcribeSystem: TRANSCRIBE_SYSTEM,
            transcribePrompt: TRANSCRIBE_PROMPT,
            transcribeModel: modelLabel(transcribeModel()),
            closingText: GRADER_CLOSING_TEXT,
            transcriptionHeader: TRANSCRIPTION_HEADER,
            variables: GRADER_VARIABLES,
        },
    });
}

export async function PATCH(request: NextRequest, context: Params) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ success: false, error: "Cuerpo inválido." }, { status: 400 });

    const data: Prisma.QuickGradingSessionUpdateInput = {};
    if (typeof body.title === "string" && body.title.trim()) data.title = body.title.trim().slice(0, 120);
    if ("criteria" in body) data.criteria = parseCriteria(body.criteria) as unknown as Prisma.InputJsonValue;
    if ("subject" in body) {
        const subject = typeof body.subject === "string" && body.subject ? body.subject : null;
        if (subject && !(await getRoutingPolicies()).some((p) => p.subject === subject)) {
            return NextResponse.json({ success: false, error: "Asignatura no reconocida." }, { status: 400 });
        }
        data.subject = subject;
        data.subjectSource = subject ? "profesor" : null;
    }
    if ("modelOverride" in body) {
        const model = typeof body.modelOverride === "string" && body.modelOverride ? getModel(body.modelOverride) : null;
        if (body.modelOverride && !model) return NextResponse.json({ success: false, error: "Modelo desconocido." }, { status: 400 });
        data.modelOverride = model?.id ?? null;
    }
    if ("temperatureOverride" in body) {
        const t = body.temperatureOverride === null || body.temperatureOverride === "" ? null : Number(body.temperatureOverride);
        if (t !== null && (!Number.isFinite(t) || t < 0 || t > 2)) return NextResponse.json({ success: false, error: "La temperatura va de 0 a 2." }, { status: 400 });
        data.temperatureOverride = t;
    }
    for (const key of ["twoStep", "tools"] as const) {
        if (key in body) data[key] = typeof body[key] === "boolean" ? (body[key] as boolean) : null;
    }
    if ("passingPct" in body) {
        const p = Number(body.passingPct);
        if (!Number.isFinite(p) || p < 1 || p > 99) return NextResponse.json({ success: false, error: "El % de aprobación va de 1 a 99." }, { status: 400 });
        data.passingPct = p;
    }
    // 06-nov-2026: prompts propios. Vacío o igual al de producción = null (usa el de producción).
    const defaults: Record<string, string> = {
        graderSystem: GRADER_SYSTEM_TEMPLATE,
        graderInstructions: GRADER_INSTRUCTIONS_TEMPLATE,
        transcribeSystem: TRANSCRIBE_SYSTEM,
        transcribePrompt: TRANSCRIBE_PROMPT,
    };
    for (const key of ["graderSystem", "graderInstructions", "transcribeSystem", "transcribePrompt"] as const) {
        if (!(key in body)) continue;
        const text = typeof body[key] === "string" ? (body[key] as string).trim() : "";
        if (text.length > 30000) return NextResponse.json({ success: false, error: "El prompt es demasiado largo (máx. 30.000 caracteres)." }, { status: 400 });
        data[key] = text && text !== defaults[key].trim() ? text : null;
    }
    if ("transcribeModelOverride" in body) {
        const model = typeof body.transcribeModelOverride === "string" && body.transcribeModelOverride ? getModel(body.transcribeModelOverride) : null;
        if (body.transcribeModelOverride && !model) return NextResponse.json({ success: false, error: "Modelo transcriptor desconocido." }, { status: 400 });
        data.transcribeModelOverride = model?.id ?? null;
    }
    if ("extraContext" in body) data.extraContext = typeof body.extraContext === "string" && body.extraContext.trim() ? body.extraContext.trim().slice(0, 5000) : null;

    try {
        await prisma.quickGradingSession.update({ where: { id }, data });
        return NextResponse.json({ success: true });
    } catch {
        return NextResponse.json({ success: false, error: "Sesión no encontrada." }, { status: 404 });
    }
}

export async function DELETE(_request: NextRequest, context: Params) {
    const auth = await requireLabAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const session = await prisma.quickGradingSession.findUnique({ where: { id }, include: { files: { select: { fileUrl: true } } } });
    if (!session) return NextResponse.json({ success: false, error: "Sesión no encontrada." }, { status: 404 });
    await prisma.quickGradingSession.delete({ where: { id } });
    // Solo se borran archivos de la carpeta de la corrección rápida.
    const urls = [session.pautaFileUrl, ...session.files.map((f) => f.fileUrl)].filter((u) => parseUploadUrl(u)?.folder === QUICK_FOLDER);
    await Promise.allSettled(urls.map((u) => deleteUpload(u)));
    return NextResponse.json({ success: true });
}
