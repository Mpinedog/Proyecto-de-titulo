// Script de medición (ver README.md de esta carpeta).
// 31-oct-2026: repite la medición de dos pasos con las optimizaciones de costo
// (Gemini 3.6 Flash con su identificador real, razonamiento mínimo en la Ingesta,
// instrucciones antes del examen). Código de la app, base LOCAL, evaluación de demo.
// Por corrida y examen: una transcripción nueva (PDF de Pruebas/anonimizados) y una
// corrección sobre ella. No guarda correcciones; sí queda el registro de ejecuciones.
//
//   MC_OUT=<carpeta> MC_ANON_DIR=<Pruebas/anonimizados> [MC_RUNS=3] [MC_BUDGET_USD=1.2]
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const LOCAL = "postgresql://postgres:postgres@localhost:5432/examai";
const OUT = process.env.MC_OUT!;
const ANON = process.env.MC_ANON_DIR!;
const RUNS = Number(process.env.MC_RUNS ?? 3);
const BUDGET = Number(process.env.MC_BUDGET_USD ?? 1.2);
const DEMO = "3c9dd387-d5dd-4963-b52a-e84e114ddf19";
const MODEL = "gemini-3.6-flash";

it("medición de costos", async () => {
    process.env.DATABASE_URL = LOCAL;
    process.env.DIRECT_URL = LOCAL;
    delete process.env.STAGE;
    const env = fs.readFileSync(".env", "utf8");
    for (const k of ["GEMINI_API_KEY", "STORAGE_DRIVER", "S3_BUCKET", "AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) {
        const m = new RegExp(`^${k}=["']?([^"'\\r\\n#]+)`, "m").exec(env);
        if (m) process.env[k] = m[1].trim();
    }
    const { prisma } = await import("@/lib/prisma");
    const { transcribeExam } = await import("@/lib/transcriber");
    const { prepareGrading, runGrading, storeTranscription } = await import("@/lib/gradingService");
    const { estimateCostUsd } = await import("@/lib/models");
    const db = await prisma.$queryRaw<Array<{ db: string }>>`select current_database() as db`;
    expect(db[0].db).toBe("examai");

    fs.mkdirSync(OUT, { recursive: true });
    const logFile = path.join(OUT, "log.txt");
    const resultsFile = path.join(OUT, "resultados.jsonl");
    const log = (line: string) => { console.log(line); fs.appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`); };

    let spent = 0;
    const usage = async (traceId: string | null) => {
        const t = traceId ? await prisma.evaluationTrace.findUnique({
            where: { id: traceId },
            select: { modelUsed: true, promptTokens: true, completionTokens: true, cacheCreationTokens: true, cacheReadTokens: true, notes: true },
        }) : null;
        if (!t) throw new Error("llamada sin registro de ejecución");
        const cost = estimateCostUsd(t.modelUsed, t) ?? 0;
        spent += cost;
        return { modelo: t.modelUsed, entrada: t.promptTokens, salida: t.completionTokens, cache: t.cacheReadTokens, notas: t.notes, cost };
    };

    const subs = await prisma.submission.findMany({ where: { assessmentId: DEMO }, select: { id: true, fileUrl: true } });
    const byCode = new Map<string, { id: string; fileUrl: string }>();
    for (const s of subs) {
        const m = /-(A\d)\.pdf$/.exec(s.fileUrl ?? "") ?? (/examen_demo_anonimizado\.pdf$/.test(s.fileUrl ?? "") ? [null, "A3"] : null);
        if (m && s.fileUrl) byCode.set(m[1]!, { id: s.id, fileUrl: s.fileUrl });
    }
    expect(byCode.size).toBe(8);
    const codes = [...byCode.keys()].sort();
    const done = new Set(fs.existsSync(resultsFile)
        ? fs.readFileSync(resultsFile, "utf8").split("\n").filter(Boolean).map((l) => { const r = JSON.parse(l); return `${r.run}|${r.examen}`; })
        : []);

    // Las corridas van una tras otra: dos corridas del mismo examen comparten la entrega.
    for (let run = 1; run <= RUNS; run++) {
        const queue = [...codes];
        const worker = async () => {
            for (let code = queue.shift(); code; code = queue.shift()) {
                if (done.has(`${run}|${code}`)) continue;
                if (spent >= BUDGET) { log(`tope de US$${BUDGET}: se omite ${run}|${code}`); continue; }
                const sub = byCode.get(code)!;
                for (let attempt = 1; attempt <= 3; attempt++) {
                    try {
                        const dir = path.join(OUT, `M${run}`);
                        fs.mkdirSync(dir, { recursive: true });
                        const file = path.join(dir, `${code}.txt`);
                        let ingesta = null;
                        if (!fs.existsSync(file)) {
                            const t0 = Date.now();
                            const t = await transcribeExam(
                                { kind: "document", data: fs.readFileSync(path.join(ANON, `${code}.pdf`)).toString("base64") },
                                { assessmentId: DEMO, submissionId: sub.id },
                            );
                            ingesta = { ...(await usage(t.traceId)), segundos: (Date.now() - t0) / 1000, caracteres: t.text.length };
                            fs.writeFileSync(file, t.text);
                        }
                        await storeTranscription(sub.id, sub.fileUrl, { text: fs.readFileSync(file, "utf8"), modelUsed: MODEL, traceId: null });
                        const prepared = await prepareGrading(DEMO, sub.id);
                        // Nunca leer el archivo del almacenamiento: sin transcripción, no se corrige.
                        if (!prepared.submission.transcription) throw new Error("la entrega no tiene la transcripción del experimento");
                        prepared.decision = { ...prepared.decision, model: MODEL, twoStep: true, tools: false };
                        const t0 = Date.now();
                        const r = await runGrading(prepared);
                        if (!r.transcriptionUsed) throw new Error("corrigió sin transcripción");
                        const grader = { ...(await usage(r.traceId)), segundos: (Date.now() - t0) / 1000 };
                        const row = {
                            run, examen: code, total: r.totalScore, nota: r.nota, totalSource: r.totalSource,
                            puntajes: Object.fromEntries(r.questionScores.map((q) => [prepared.assessment.criteria.find((c) => c.id === q.criteriaId)!.name, q.score])),
                            toolCalls: 0, costUsd: grader.cost + (ingesta?.cost ?? 0), segundos: grader.segundos + (ingesta?.segundos ?? 0), ingesta, grader,
                        };
                        fs.appendFileSync(resultsFile, JSON.stringify(row) + "\n");
                        log(`${run}|${code}: total ${r.totalScore}, nota ${r.nota}, US$${row.costUsd.toFixed(4)}, salida ${ingesta?.salida}+${grader.salida}, caché ${grader.cache}`);
                        break;
                    } catch (e) {
                        log(`${run}|${code} intento ${attempt}: ERROR ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
                        if (attempt < 3) await new Promise((res) => setTimeout(res, 20000));
                    }
                }
            }
        };
        await Promise.all([worker(), worker(), worker()]);
    }
    log(`total US$${spent.toFixed(3)}`);
    await prisma.$disconnect();
}, 2 * 60 * 60 * 1000);
