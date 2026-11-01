// Script de medición (ver README.md de esta carpeta).
// 18-oct-2026: Fase 3 — efecto de las herramientas de cálculo con el código de
// la app (gradingService → Router → Grader → runLlm con ciclo de herramientas).
// Base LOCAL de Docker, evaluación de demo (8 exámenes anonimizados).
//
//   1. Una transcripción en resolución alta por examen, desde los PDF de
//      Pruebas/anonimizados (no desde el almacenamiento: la copia de A2 en la
//      demo es anterior a la corrección del incidente de privacidad).
//   2. Sobre esa misma transcripción: VR_RUNS corridas sin herramientas y
//      VR_RUNS con herramientas. No guarda correcciones; sí queda el registro.
//
//   VR_OUT=<carpeta> VR_ANON_DIR=<Pruebas/anonimizados> [VR_RUNS=3] [VR_BUDGET_USD=3.5]
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const LOCAL = "postgresql://postgres:postgres@localhost:5432/examai";
const OUT = process.env.VR_OUT!;
const ANON = process.env.VR_ANON_DIR!;
const RUNS = Number(process.env.VR_RUNS ?? 3);
const BUDGET = Number(process.env.VR_BUDGET_USD ?? 3.5);
const DEMO = "3c9dd387-d5dd-4963-b52a-e84e114ddf19";

it("herramientas en la app", async () => {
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

    fs.mkdirSync(path.join(OUT, "transcripciones"), { recursive: true });
    const logFile = path.join(OUT, "log.txt");
    const resultsFile = path.join(OUT, "resultados.jsonl");
    const log = (line: string) => { console.log(line); fs.appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`); };
    let spent = 0;
    const costOf = async (traceId: string | null) => {
        if (!traceId) return { cost: 0, toolCalls: 0 };
        const t = await prisma.evaluationTrace.findUnique({ where: { id: traceId }, select: { modelUsed: true, promptTokens: true, completionTokens: true, toolCalls: true } });
        if (!t) return { cost: 0, toolCalls: 0 };
        const cost = estimateCostUsd(t.modelUsed, { promptTokens: t.promptTokens, completionTokens: t.completionTokens, cacheCreationTokens: 0, cacheReadTokens: 0 }) ?? 0;
        return { cost, toolCalls: Array.isArray(t.toolCalls) ? t.toolCalls.length : 0 };
    };

    // Entrega de la demo → código del examen (por el nombre del archivo).
    const subs = await prisma.submission.findMany({ where: { assessmentId: DEMO }, select: { id: true, fileUrl: true } });
    const byCode = new Map<string, { id: string; fileUrl: string }>();
    for (const s of subs) {
        const m = /-(A\d)\.pdf$/.exec(s.fileUrl ?? "") ?? (/examen_demo_anonimizado\.pdf$/.test(s.fileUrl ?? "") ? [null, "A3"] : null);
        if (m && s.fileUrl) byCode.set(m[1]!, { id: s.id, fileUrl: s.fileUrl });
    }
    expect(byCode.size).toBe(8);
    const codes = [...byCode.keys()].sort();

    // 1. Transcripción nueva por examen (si ya se hizo en esta carpeta, se reutiliza).
    for (const code of codes) {
        const sub = byCode.get(code)!;
        const file = path.join(OUT, "transcripciones", `${code}.txt`);
        if (!fs.existsSync(file)) {
            const input = { kind: "document" as const, data: fs.readFileSync(path.join(ANON, `${code}.pdf`)).toString("base64") };
            const t = await transcribeExam(input, { assessmentId: DEMO, submissionId: sub.id });
            spent += (await costOf(t.traceId)).cost;
            fs.writeFileSync(file, t.text);
            log(`transcripción ${code}: ${t.text.length} car.`);
        }
        await storeTranscription(sub.id, sub.fileUrl, { text: fs.readFileSync(file, "utf8"), modelUsed: "gemini-3.5-flash", traceId: null });
    }

    // 2. Correcciones sobre la misma transcripción, con y sin herramientas.
    const done = new Set(fs.existsSync(resultsFile)
        ? fs.readFileSync(resultsFile, "utf8").split("\n").filter(Boolean).map((l) => { const r = JSON.parse(l); return `${r.config}|${r.run}|${r.examen}`; })
        : []);
    const queue: Array<{ config: "sin" | "con"; run: number; code: string }> = [];
    for (let run = 1; run <= RUNS; run++) for (const config of ["sin", "con"] as const) for (const code of codes) queue.push({ config, run, code });

    async function worker() {
        for (let job = queue.shift(); job; job = queue.shift()) {
            const key = `${job.config}|${job.run}|${job.code}`;
            if (done.has(key)) continue;
            if (spent >= BUDGET) { log(`tope de US$${BUDGET}: se omite ${key}`); continue; }
            for (let attempt = 1; attempt <= 3; attempt++) {
                try {
                    const prepared = await prepareGrading(DEMO, byCode.get(job.code)!.id);
                    // Nunca leer el archivo del almacenamiento: sin transcripción, no se corrige.
                    if (!prepared.submission.transcription) throw new Error("la entrega no tiene la transcripción del experimento");
                    prepared.decision = { ...prepared.decision, model: "gemini-3.5-flash", twoStep: true, tools: job.config === "con" };
                    const t0 = Date.now();
                    const r = await runGrading(prepared);
                    if (!r.transcriptionUsed) throw new Error("corrigió sin transcripción");
                    const { cost, toolCalls } = await costOf(r.traceId);
                    spent += cost;
                    const row = {
                        config: job.config, run: job.run, examen: job.code,
                        total: r.totalScore, nota: r.nota, totalSource: r.totalSource,
                        puntajes: Object.fromEntries(r.questionScores.map((q) => [prepared.assessment.criteria.find((c) => c.id === q.criteriaId)!.name, q.score])),
                        toolCalls, costUsd: cost, segundos: (Date.now() - t0) / 1000,
                    };
                    fs.appendFileSync(resultsFile, JSON.stringify(row) + "\n");
                    log(`${key}: total ${r.totalScore}, nota ${r.nota}, herramientas ${toolCalls}, US$${cost.toFixed(4)}`);
                    break;
                } catch (e) {
                    log(`${key} intento ${attempt}: ERROR ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
                    if (attempt < 3) await new Promise((res) => setTimeout(res, 20000));
                }
            }
        }
    }
    await Promise.all([worker(), worker(), worker()]);
    log(`total US$${spent.toFixed(3)}`);
    await prisma.$disconnect();
}, 2 * 60 * 60 * 1000);
