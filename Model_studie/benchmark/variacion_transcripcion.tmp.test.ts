// Script de medición (ver README.md de esta carpeta).
// 18-oct-2026: cuánto varía la transcripción del Agente de Ingesta entre
// corridas, y si la resolución con que Gemini lee el PDF cambia la fidelidad.
// Usa transcribeExam() de la app tal cual (mismo prompt, modelo y parámetros).
// Base LOCAL de Docker: el registro de ejecuciones queda ahí, asociado a la
// evaluación de demo. Los PDF son los de Pruebas/anonimizados.
//
//   VR_SET=L  resolución por defecto (como la app hoy)
//   VR_SET=H  resolución alta (MEDIA_RESOLUTION_HIGH, solo en este experimento)
//
//   VR_SET=L VR_OUT=<carpeta> VR_ANON_DIR=<Pruebas/anonimizados> [VR_RUNS=3] [VR_BUDGET_USD=1]
import fs from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";

// Resolución alta sin tocar la app: se envuelve el cliente de Gemini que usa llmRun.ts.
vi.mock("@google/genai", async (importOriginal) => {
    const mod = await importOriginal<typeof import("@google/genai")>();
    if (process.env.VR_SET !== "H") return mod;
    class HighResGoogleGenAI extends mod.GoogleGenAI {
        constructor(options: ConstructorParameters<typeof mod.GoogleGenAI>[0]) {
            super(options);
            const generate = this.models.generateContent.bind(this.models);
            (this.models as { generateContent: typeof generate }).generateContent = (params) =>
                generate({ ...params, config: { ...params.config, mediaResolution: mod.MediaResolution.MEDIA_RESOLUTION_HIGH } });
        }
    }
    return { ...mod, GoogleGenAI: HighResGoogleGenAI };
});

const LOCAL = "postgresql://postgres:postgres@localhost:5432/examai";
const SET = process.env.VR_SET ?? "L";
const OUT = process.env.VR_OUT!;
const ANON = process.env.VR_ANON_DIR!;
const RUNS = Number(process.env.VR_RUNS ?? 3);
const BUDGET = Number(process.env.VR_BUDGET_USD ?? 1);
const DEMO = "3c9dd387-d5dd-4963-b52a-e84e114ddf19";
const CODES = ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8"];

it(`variación de la transcripción (set ${SET})`, async () => {
    process.env.DATABASE_URL = LOCAL;
    process.env.DIRECT_URL = LOCAL;
    delete process.env.STAGE;
    const env = fs.readFileSync(".env", "utf8");
    const m = /^GEMINI_API_KEY=["']?([^"'\r\n#]+)/m.exec(env);
    if (m) process.env.GEMINI_API_KEY = m[1].trim();
    const { prisma } = await import("@/lib/prisma");
    const { transcribeExam } = await import("@/lib/transcriber");
    const { estimateCostUsd } = await import("@/lib/models");
    const db = await prisma.$queryRaw<Array<{ db: string }>>`select current_database() as db`;
    expect(db[0].db).toBe("examai");

    fs.mkdirSync(OUT, { recursive: true });
    const logFile = path.join(OUT, "log.txt");
    const log = (line: string) => { console.log(line); fs.appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`); };

    const queue: Array<{ run: number; code: string }> = [];
    for (let run = 1; run <= RUNS; run++) for (const code of CODES) queue.push({ run, code });
    let spent = 0;

    async function worker() {
        for (let job = queue.shift(); job; job = queue.shift()) {
            const dir = path.join(OUT, `${SET}${job.run}`);
            const file = path.join(dir, `${job.code}.txt`);
            if (fs.existsSync(file)) continue;
            if (spent >= BUDGET) { log(`tope de US$${BUDGET}: se omite ${SET}${job.run}/${job.code}`); continue; }
            const input = { kind: "document" as const, data: fs.readFileSync(path.join(ANON, `${job.code}.pdf`)).toString("base64") };
            for (let attempt = 1; attempt <= 3; attempt++) {
                const t0 = Date.now();
                try {
                    const t = await transcribeExam(input, { assessmentId: DEMO, submissionId: undefined as unknown as string });
                    const trace = t.traceId
                        ? await prisma.evaluationTrace.findUnique({ where: { id: t.traceId }, select: { promptTokens: true, completionTokens: true } })
                        : null;
                    const cost = trace
                        ? estimateCostUsd(t.modelUsed, { promptTokens: trace.promptTokens, completionTokens: trace.completionTokens, cacheCreationTokens: 0, cacheReadTokens: 0 }) ?? 0
                        : 0;
                    spent += cost;
                    fs.mkdirSync(dir, { recursive: true });
                    fs.writeFileSync(file, t.text);
                    log(`${SET}${job.run}/${job.code}: ${t.text.length} car., ${((Date.now() - t0) / 1000).toFixed(0)} s, entrada ${trace?.promptTokens}, salida ${trace?.completionTokens}, US$${cost.toFixed(4)}`);
                    break;
                } catch (e) {
                    const msg = e instanceof Error ? e.message : String(e);
                    log(`${SET}${job.run}/${job.code} intento ${attempt}: ERROR ${msg.slice(0, 200)}`);
                    if (attempt < 3) await new Promise((r) => setTimeout(r, 20000));
                }
            }
        }
    }
    await Promise.all([worker(), worker(), worker()]);
    log(`set ${SET}: total US$${spent.toFixed(3)}`);
    await prisma.$disconnect();
}, 60 * 60 * 1000);
