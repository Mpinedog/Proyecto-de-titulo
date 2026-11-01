// 1-nov-2026: aísla el efecto del orden del mensaje del Grader. Código de la app, base
// LOCAL, evaluación de demo, Gemini 3.6 Flash, dos pasos sin herramientas. Las dos
// condiciones usan las mismas transcripciones (las del 18-oct), así que lo único que
// cambia es el orden. Además, "nuevo" contra la medición del 31-oct aísla la transcripción.
//   nuevo:   pauta, instrucciones, transcripción, cierre (como la app)
//   antiguo: pauta, transcripción, instrucciones (como antes del 31-oct)
//
//   OM_OUT=<carpeta> OM_TRANSCRIPCIONES=<carpeta con A#.txt> [OM_RUNS=3] [OM_BUDGET_USD=0.95]
import fs from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";

const state = { order: "nuevo" as "nuevo" | "antiguo" };

vi.mock("@/lib/llmRun", async (importOriginal) => {
    const mod = await importOriginal<typeof import("@/lib/llmRun")>();
    return {
        ...mod,
        runLlm: (input: Parameters<typeof mod.runLlm>[0]) => {
            if (state.order === "nuevo" || input.agentRole !== "Grader") return mod.runLlm(input);
            if (input.content.length !== 4) throw new Error("el mensaje del Grader no tiene la forma esperada");
            const [pauta, instrucciones, transcripcion] = input.content;
            const text = (instrucciones as { text: string }).text;
            return mod.runLlm({ ...input, content: [pauta, transcripcion, { type: "text", text }] });
        },
    };
});

const LOCAL = "postgresql://postgres:postgres@localhost:5432/examai";
const OUT = process.env.OM_OUT!;
const TRANSCRIPCIONES = process.env.OM_TRANSCRIPCIONES!;
const RUNS = Number(process.env.OM_RUNS ?? 3);
const BUDGET = Number(process.env.OM_BUDGET_USD ?? 0.95);
const DEMO = "3c9dd387-d5dd-4963-b52a-e84e114ddf19";
const MODEL = "gemini-3.6-flash";

it("orden del mensaje", async () => {
    process.env.DATABASE_URL = LOCAL;
    process.env.DIRECT_URL = LOCAL;
    delete process.env.STAGE;
    const env = fs.readFileSync(".env", "utf8");
    for (const k of ["GEMINI_API_KEY", "STORAGE_DRIVER", "S3_BUCKET", "AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) {
        const m = new RegExp(`^${k}=["']?([^"'\\r\\n#]+)`, "m").exec(env);
        if (m) process.env[k] = m[1].trim();
    }
    const { prisma } = await import("@/lib/prisma");
    const { prepareGrading, runGrading, storeTranscription } = await import("@/lib/gradingService");
    const { estimateCostUsd } = await import("@/lib/models");
    const db = await prisma.$queryRaw<Array<{ db: string }>>`select current_database() as db`;
    expect(db[0].db).toBe("examai");

    fs.mkdirSync(OUT, { recursive: true });
    const logFile = path.join(OUT, "log.txt");
    const resultsFile = path.join(OUT, "resultados.jsonl");
    const log = (line: string) => { console.log(line); fs.appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`); };

    const subs = await prisma.submission.findMany({ where: { assessmentId: DEMO }, select: { id: true, fileUrl: true } });
    const byCode = new Map<string, { id: string; fileUrl: string }>();
    for (const s of subs) {
        const m = /-(A\d)\.pdf$/.exec(s.fileUrl ?? "") ?? (/examen_demo_anonimizado\.pdf$/.test(s.fileUrl ?? "") ? [null, "A3"] : null);
        if (m && s.fileUrl) byCode.set(m[1]!, { id: s.id, fileUrl: s.fileUrl });
    }
    expect(byCode.size).toBe(8);
    const codes = [...byCode.keys()].sort();
    // {run} en OM_TRANSCRIPCIONES: una carpeta de transcripciones por corrida.
    const storeAll = async (run: number) => {
        for (const code of codes) {
            const sub = byCode.get(code)!;
            await storeTranscription(sub.id, sub.fileUrl, { text: fs.readFileSync(path.join(TRANSCRIPCIONES.replace("{run}", String(run)), `${code}.txt`), "utf8"), modelUsed: MODEL, traceId: null });
        }
    };

    let spent = 0;
    const done = new Set(fs.existsSync(resultsFile)
        ? fs.readFileSync(resultsFile, "utf8").split("\n").filter(Boolean).map((l) => { const r = JSON.parse(l); return `${r.config}|${r.run}|${r.examen}`; })
        : []);

    // Las condiciones se turnan dentro de cada corrida, para no confundir el orden con la hora.
    for (let run = 1; run <= RUNS; run++) {
        await storeAll(run);
        const orders = (process.env.OM_ORDERS?.split(",") ?? (run % 2 ? ["antiguo", "nuevo"] : ["nuevo", "antiguo"])) as Array<"nuevo" | "antiguo">;
        for (const order of orders) {
            state.order = order;
            const queue = [...codes];
            const worker = async () => {
                for (let code = queue.shift(); code; code = queue.shift()) {
                    const key = `${order}|${run}|${code}`;
                    if (done.has(key)) continue;
                    if (spent >= BUDGET) { log(`tope de US$${BUDGET}: se omite ${key}`); continue; }
                    for (let attempt = 1; attempt <= 3; attempt++) {
                        try {
                            const prepared = await prepareGrading(DEMO, byCode.get(code)!.id);
                            // Nunca leer el archivo del almacenamiento: sin transcripción, no se corrige.
                            if (!prepared.submission.transcription) throw new Error("la entrega no tiene la transcripción del experimento");
                            prepared.decision = { ...prepared.decision, model: MODEL, twoStep: true, tools: false };
                            const t0 = Date.now();
                            const r = await runGrading(prepared);
                            if (!r.transcriptionUsed) throw new Error("corrigió sin transcripción");
                            const t = await prisma.evaluationTrace.findUnique({ where: { id: r.traceId! }, select: { modelUsed: true, promptTokens: true, completionTokens: true, cacheCreationTokens: true, cacheReadTokens: true, notes: true } });
                            if (!t) throw new Error("llamada sin registro de ejecución");
                            const cost = estimateCostUsd(t.modelUsed, t) ?? 0;
                            spent += cost;
                            const row = {
                                config: order, run, examen: code, total: r.totalScore, nota: r.nota, totalSource: r.totalSource,
                                puntajes: Object.fromEntries(r.questionScores.map((q) => [prepared.assessment.criteria.find((c) => c.id === q.criteriaId)!.name, q.score])),
                                toolCalls: 0, costUsd: cost, segundos: (Date.now() - t0) / 1000,
                                entrada: t.promptTokens, salida: t.completionTokens, cache: t.cacheReadTokens, notas: t.notes,
                            };
                            fs.appendFileSync(resultsFile, JSON.stringify(row) + "\n");
                            log(`${key}: total ${r.totalScore}, nota ${r.nota}, salida ${t.completionTokens}, US$${cost.toFixed(4)}`);
                            break;
                        } catch (e) {
                            log(`${key} intento ${attempt}: ERROR ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
                            if (attempt < 3) await new Promise((res) => setTimeout(res, 20000));
                        }
                    }
                }
            };
            await Promise.all([worker(), worker(), worker()]);
        }
    }
    log(`total US$${spent.toFixed(3)}`);
    await prisma.$disconnect();
}, 2 * 60 * 60 * 1000);
