// Script de medición (ver README.md de esta carpeta).
// Experimento: puntuar con un modelo de Bedrock (Amazon, Meta, Google, …) la
// MISMA transcripción ya hecha de cada examen, con la pauta como texto. Aísla
// el paso de puntuar: todos los modelos reciben exactamente la misma entrada.
// Usa el Grader de la app sin modificarlo (se reemplaza runLlm por el ciclo de
// herramientas contra Bedrock). Base LOCAL de Docker; no guarda nada en la app.
//
//   VAR_NAME=llama4m VAR_BEDROCK_MODEL=us.meta.llama4-maverick-17b-instruct-v1:0
//   [VAR_TOOLS=0] [VAR_RUNS=1] [VAR_CODES=A8] [VAR_MAX_REQUESTS=40]
//   [VAR_PRICE_IN=0.24 VAR_PRICE_OUT=0.97]  (US$ por millón, solo para estimar)
import fs from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import type { LlmRunInput, LlmRunResult } from "@/lib/llmRun";
import type { ToolLoopResult } from "@/lib/toolLoop";

const LOCAL = "postgresql://postgres:postgres@localhost:5432/examai";
const HITO = process.env.BENCH_DIR!;
const NAME = process.env.VAR_NAME!;
const BEDROCK_MODEL = process.env.VAR_BEDROCK_MODEL!;
const USE_TOOLS = process.env.VAR_TOOLS !== "0";
const RUNS = Number(process.env.VAR_RUNS ?? 1);
const MAX_REQUESTS = Number(process.env.VAR_MAX_REQUESTS ?? 40); // tope de llamadas al modelo
const ONLY = (process.env.VAR_CODES ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const PRICE_IN = Number(process.env.VAR_PRICE_IN ?? 0);
const PRICE_OUT = Number(process.env.VAR_PRICE_OUT ?? 0);

const current: { code: string; loop: ToolLoopResult | null; requests: number } = { code: "", loop: null, requests: 0 };

vi.mock("@/lib/llmRun", () => ({
    markTraceFailed: async () => undefined,
    runLlm: async (input: LlmRunInput): Promise<LlmRunResult> => {
        const { createBedrockToolSession } = await import("@/lib/toolLoopBedrock");
        const { runToolLoop } = await import("@/lib/toolLoop");
        const { GRADING_TOOLS, runGradingTool } = await import("@/lib/gradingTools");
        const t0 = Date.now();
        const pauta = fs.readFileSync(path.join(HITO, "pauta_texto.txt"), "utf8");
        const examen = fs.readFileSync(path.join(HITO, "transcripciones", `${current.code}.txt`), "utf8");
        const prompt = input.content.filter((b) => b.type === "text").map((b) => (b.type === "text" ? b.text : "")).join("\n");
        const session = createBedrockToolSession({
            apiKey: process.env.BEDROCK_API_KEY!,
            region: process.env.AWS_REGION ?? "us-east-2",
            model: BEDROCK_MODEL,
            system: input.system,
            // Los adjuntos (pauta y examen en PDF) se reemplazan por su versión en texto.
            content: [
                { text: `=== ARCHIVO ADJUNTO 1: PAUTA DE CORRECCIÓN ===\n${pauta}` },
                { text: `=== ARCHIVO ADJUNTO 2: EXAMEN DEL ALUMNO (transcripción literal) ===\n${examen}` },
                { text: prompt },
            ],
            tools: USE_TOOLS ? GRADING_TOOLS : [],
            maxTokens: Math.min(input.maxTokens, 8000),
            temperature: 0,
        });
        const loop = await runToolLoop({ session, runTool: runGradingTool, maxSteps: 8 });
        current.loop = loop;
        current.requests += loop.turns;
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
            effective: { thinking: "off", effort: null, temperature: 0 },
        };
    },
}));

const EXTRA_BASE = `Los dos archivos adjuntos vienen como texto al inicio de este mensaje. El examen NO es el escaneo original: es una transcripción literal, hecha previamente, de lo que el alumno escribió a mano (las fórmulas van en notación LaTeX). Corrige sobre esa transcripción. "[tachado]" marca contenido que el alumno tachó, "[ilegible]" lo que no se pudo leer y "[dudoso]" una lectura incierta. "RESULTADO FINAL:" marca lo que el alumno destacó como respuesta.`;
const EXTRA_TOOLS = `

Dispones de herramientas de cálculo exacto. Úsalas para comprobar hechos antes de puntuar:
- Antes de afirmar que un resultado numérico del alumno (una inversa, L, U, una matriz escalonada, un vector) es correcto o incorrecto, compáralo con el de la pauta usando comparar_matrices.
- Para comprobar una inversa o una factorización, usa verificar_producto.
- Si necesitas saber en qué paso del escalonamiento se equivocó el alumno, usa aplicar_operaciones_fila.
Las herramientas solo aceptan números: si una matriz tiene parámetros (a, k, p), razona esa parte sin ellas. Cuando termines de comprobar, responde únicamente con el JSON pedido.`;

it(`Bedrock ${NAME} (${BEDROCK_MODEL}, herramientas: ${USE_TOOLS ? "sí" : "no"})`, async () => {
    process.env.DATABASE_URL = LOCAL;
    process.env.DIRECT_URL = LOCAL;
    delete process.env.STAGE;
    const env = fs.readFileSync(".env", "utf8");
    for (const k of ["BEDROCK_API_KEY", "AWS_REGION", "STORAGE_DRIVER", "S3_BUCKET", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) {
        const m = new RegExp(`^${k}=["']?([^"'\\r\\n#]+)`, "m").exec(env);
        if (m) process.env[k] = m[1].trim();
    }
    const { prisma } = await import("@/lib/prisma");
    const { prepareGrading, runGrading } = await import("@/lib/gradingService");
    const db = await prisma.$queryRaw<Array<{ db: string }>>`select current_database() as db`;
    expect(db[0].db).toBe("examai"); // la de producción se llama "postgres"

    const evalId: string = JSON.parse(fs.readFileSync(path.join(HITO, "flujo-gemini-3.5-flash.json"), "utf8")).evaluationId;
    const out = path.join(HITO, `variante-${NAME}.json`);
    const state = fs.existsSync(out)
        ? JSON.parse(fs.readFileSync(out, "utf8"))
        : { name: NAME, model: BEDROCK_MODEL, tools_enabled: USE_TOOLS, runs: {}, comments: {}, tools: {}, usage: [], errors: [], costUsd: 0 };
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
            if (current.requests >= MAX_REQUESTS) { stopped = `tope de ${MAX_REQUESTS} llamadas`; break; }
            const t0 = Date.now();
            current.code = code;
            current.loop = null;
            try {
                const prepared = await prepareGrading(evalId, byCode[code]);
                prepared.assessment.aiExtraContext = EXTRA_BASE + (USE_TOOLS ? EXTRA_TOOLS : "");
                const result = await runGrading(prepared, {});
                const loop = current.loop as ToolLoopResult | null;
                const names = new Map(prepared.assessment.criteria.map((c) => [c.id, c.name]));
                state.runs[r][code] = Object.fromEntries(result.questionScores.map((q) => [names.get(q.criteriaId)!, q.score]));
                (state.comments[r] ??= {})[code] = Object.fromEntries(result.questionScores.map((q) => [names.get(q.criteriaId)!, q.comment]));
                (state.tools[r] ??= {})[code] = loop?.steps.flatMap((s) => s.results.map((x) => ({ name: x.call.name, args: x.call.args, result: x.result }))) ?? [];
                const cost = (result.promptTokens * PRICE_IN + result.completionTokens * PRICE_OUT) / 1e6;
                state.costUsd = Number((state.costUsd + cost).toFixed(5));
                state.usage.push({ run: r, code, in: result.promptTokens, out: result.completionTokens, ms: Date.now() - t0, cost: Number(cost.toFixed(5)), turns: loop?.turns ?? 0, toolCalls: loop?.toolCallCount ?? 0, stoppedBy: loop?.stoppedBy ?? null, source: result.totalSource, questions: result.questionScores.length });
                save();
                console.log(`${NAME} corrida ${r} ${code}: ${result.totalScore} pts (${result.totalSource}), ${loop?.toolCallCount ?? 0} herramientas en ${loop?.turns ?? 0} turnos, ${((Date.now() - t0) / 1000).toFixed(0)} s, entrada ${result.promptTokens}, salida ${result.completionTokens}`);
            } catch (e) {
                const msg = (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 260);
                state.errors.push({ run: r, code, msg });
                save();
                console.log(`${NAME} corrida ${r} ${code}: ERROR ${msg}`);
                if (/verified|403|401|quota|billing|AccessDenied|not authorized/i.test(msg)) { stopped = "acceso"; break; }
            }
        }
    }
    console.log("resumen", NAME, JSON.stringify(Object.fromEntries(Object.entries(state.runs).map(([r, v]) => [r, Object.keys(v as object).length]))), `llamadas ${current.requests}`, `US$${state.costUsd}`, stopped ?? "");
    await prisma.$disconnect();
}, 2 * 60 * 60 * 1000);
