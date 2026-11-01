// Script de medición (ver README.md de esta carpeta).
// Experimento: corrección en dos pasos (sobre la transcripción) + herramientas.
// Usa el Grader de la app sin modificarlo: se reemplaza runLlm() por el ciclo
// de herramientas (toolLoop.ts + toolLoopGemini.ts), así los prompts, el
// parseo del JSON y el cálculo del puntaje son exactamente los de la app.
// Base LOCAL de Docker; no guarda la corrección en la app ni en el registro.
//
//   VAR_NAME=herramientas VAR_MODEL=gemini-3.5-flash VAR_RUNS=1 VAR_BUDGET_USD=0.6
//   VAR_STUDENT_DIR=<carpeta con A1.pdf…> [VAR_CODES=A8]
import fs from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import type { LlmRunInput, LlmRunResult } from "@/lib/llmRun";
import type { ToolLoopResult } from "@/lib/toolLoop";

const LOCAL = "postgresql://postgres:postgres@localhost:5432/examai";
const HITO = process.env.BENCH_DIR!;
const NAME = process.env.VAR_NAME ?? "herramientas";
const MODEL = process.env.VAR_MODEL ?? "gemini-3.5-flash";
const RUNS = Number(process.env.VAR_RUNS ?? 1);
const BUDGET = Number(process.env.VAR_BUDGET_USD ?? 0.6);
const ONLY = (process.env.VAR_CODES ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const STUDENT_DIR = process.env.VAR_STUDENT_DIR!;

// Lo último que hizo el ciclo, para guardarlo junto al resultado de la corrección.
const last: { loop: ToolLoopResult | null } = { loop: null };

vi.mock("@/lib/llmRun", () => ({
    markTraceFailed: async () => undefined,
    runLlm: async (input: LlmRunInput): Promise<LlmRunResult> => {
        const { createGeminiToolSession } = await import("@/lib/toolLoopGemini");
        const { runToolLoop } = await import("@/lib/toolLoop");
        const { GRADING_TOOLS, runGradingTool } = await import("@/lib/gradingTools");
        const t0 = Date.now();
        const session = createGeminiToolSession({
            apiKey: process.env.GEMINI_API_KEY!,
            model: input.model,
            system: input.system,
            parts: input.content.map((block) => {
                if (block.type === "text") return { text: block.text };
                if ((block.type === "image" || block.type === "document") && block.source.type === "base64") {
                    return { inlineData: { mimeType: block.source.media_type, data: block.source.data } };
                }
                throw new Error(`adjunto no soportado: ${block.type}`);
            }),
            tools: GRADING_TOOLS,
            maxOutputTokens: input.maxTokens,
            thinkingLevel: "low",
        });
        const loop = await runToolLoop({ session, runTool: runGradingTool, maxSteps: 8 });
        last.loop = loop;
        return {
            text: loop.text,
            thinking: "",
            traceId: null,
            modelUsed: input.model,
            promptTokens: loop.usage.promptTokens,
            completionTokens: loop.usage.completionTokens,
            cacheCreationTokens: 0,
            cacheReadTokens: 0,
            executionTimeMs: Date.now() - t0,
            effective: { thinking: "adaptive", effort: "low", temperature: null },
        };
    },
}));

const EXTRA = `El examen adjunto NO es el escaneo original: es una transcripción literal, hecha previamente, de lo que el alumno escribió a mano (las fórmulas van en notación LaTeX). Corrige sobre esa transcripción. "[tachado]" marca contenido que el alumno tachó, "[ilegible]" lo que no se pudo leer y "[dudoso]" una lectura incierta. "RESULTADO FINAL:" marca lo que el alumno destacó como respuesta.

Dispones de herramientas de cálculo exacto. Úsalas para comprobar hechos antes de puntuar:
- Antes de afirmar que un resultado numérico del alumno (una inversa, L, U, una matriz escalonada, un vector) es correcto o incorrecto, compáralo con el de la pauta usando comparar_matrices.
- Para comprobar una inversa o una factorización, usa verificar_producto.
- Si necesitas saber en qué paso del escalonamiento se equivocó el alumno, usa aplicar_operaciones_fila.
Las herramientas solo aceptan números: si una matriz tiene parámetros (a, k, p), razona esa parte sin ellas. Cuando termines de comprobar, responde únicamente con el JSON pedido.`;

it(`variante ${NAME} (dos pasos + herramientas)`, async () => {
    process.env.DATABASE_URL = LOCAL;
    process.env.DIRECT_URL = LOCAL;
    delete process.env.STAGE;
    const env = fs.readFileSync(".env", "utf8");
    for (const k of ["GEMINI_API_KEY", "STORAGE_DRIVER", "S3_BUCKET", "AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) {
        const m = new RegExp(`^${k}=["']?([^"'\\r\\n#]+)`, "m").exec(env);
        if (m) process.env[k] = m[1].trim();
    }
    const { prisma } = await import("@/lib/prisma");
    const { prepareGrading, runGrading } = await import("@/lib/gradingService");
    const { estimateCostUsd } = await import("@/lib/models");
    const db = await prisma.$queryRaw<Array<{ db: string }>>`select current_database() as db`;
    expect(db[0].db).toBe("examai"); // la de producción se llama "postgres"

    const evalId: string = JSON.parse(fs.readFileSync(path.join(HITO, "flujo-gemini-3.5-flash.json"), "utf8")).evaluationId;
    const out = path.join(HITO, `variante-${NAME}.json`);
    const state = fs.existsSync(out)
        ? JSON.parse(fs.readFileSync(out, "utf8"))
        : { name: NAME, model: MODEL, runs: {}, comments: {}, tools: {}, usage: [], costUsd: 0 };
    const save = () => fs.writeFileSync(out, JSON.stringify(state, null, 2));

    const subs = await prisma.submission.findMany({ where: { assessmentId: evalId }, include: { student: { select: { email: true } } } });
    const byCode: Record<string, string> = {};
    for (const s of subs) {
        const m = /^alumno\.(a\d)@/.exec(s.student.email);
        if (m) byCode[m[1].toUpperCase()] = s.id;
    }
    const codes = Object.keys(byCode).sort().filter((c) => ONLY.length === 0 || ONLY.includes(c));

    let stopped: string | null = null;
    for (let r = 1; r <= RUNS && !stopped; r++) {
        state.runs[r] ??= {};
        for (const code of codes) {
            if (state.runs[r][code]) continue;
            if (state.costUsd >= BUDGET) { stopped = `tope de US$${BUDGET}`; break; }
            const t0 = Date.now();
            try {
                const prepared = await prepareGrading(evalId, byCode[code]);
                prepared.studentInput = { kind: "document", data: fs.readFileSync(path.join(STUDENT_DIR, `${code}.pdf`)).toString("base64") };
                prepared.assessment.aiExtraContext = EXTRA;
                prepared.decision = { ...prepared.decision, model: MODEL };
                last.loop = null;
                const result = await runGrading(prepared, {});
                const loop = last.loop as ToolLoopResult | null;
                const names = new Map(prepared.assessment.criteria.map((c) => [c.id, c.name]));
                state.runs[r][code] = Object.fromEntries(result.questionScores.map((q) => [names.get(q.criteriaId)!, q.score]));
                (state.comments[r] ??= {})[code] = Object.fromEntries(result.questionScores.map((q) => [names.get(q.criteriaId)!, q.comment]));
                (state.tools[r] ??= {})[code] = loop?.steps.flatMap((s) => s.results.map((x) => ({ name: x.call.name, args: x.call.args, result: x.result }))) ?? [];
                const cost = estimateCostUsd(MODEL, { promptTokens: result.promptTokens, completionTokens: result.completionTokens, cacheCreationTokens: 0, cacheReadTokens: 0 }) ?? 0;
                state.costUsd = Number((state.costUsd + cost).toFixed(5));
                state.usage.push({ run: r, code, in: result.promptTokens, out: result.completionTokens, ms: Date.now() - t0, cost: Number(cost.toFixed(5)), turns: loop?.turns ?? 0, toolCalls: loop?.toolCallCount ?? 0, stoppedBy: loop?.stoppedBy ?? null, source: result.totalSource });
                save();
                console.log(`${NAME} corrida ${r} ${code}: ${result.totalScore} pts, ${loop?.toolCallCount ?? 0} llamadas a herramientas en ${loop?.turns ?? 0} turnos, ${((Date.now() - t0) / 1000).toFixed(0)} s, US$${cost.toFixed(4)} (acum. ${state.costUsd})`);
            } catch (e) {
                const msg = (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 220);
                const loop = last.loop as ToolLoopResult | null;
                if (loop) {
                    const cost = estimateCostUsd(MODEL, { promptTokens: loop.usage.promptTokens, completionTokens: loop.usage.completionTokens, cacheCreationTokens: 0, cacheReadTokens: 0 }) ?? 0;
                    state.costUsd = Number((state.costUsd + cost).toFixed(5));
                    save();
                }
                console.log(`${NAME} corrida ${r} ${code}: ERROR ${msg}`);
                if (/quota|RESOURCE_EXHAUSTED|credit|billing/i.test(msg)) { stopped = "cuota"; break; }
            }
        }
    }
    console.log("resumen", NAME, JSON.stringify(Object.fromEntries(Object.entries(state.runs).map(([r, v]) => [r, Object.keys(v as object).length]))), `US$${state.costUsd}`, stopped ?? "");
    await prisma.$disconnect();
}, 3 * 60 * 60 * 1000);
