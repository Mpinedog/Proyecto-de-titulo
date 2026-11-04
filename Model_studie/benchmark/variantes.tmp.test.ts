// Script de medición (ver README.md de esta carpeta).
// Experimentos de calibración: corrige las 8 pruebas con una VARIANTE (modelo,
// esfuerzo de razonamiento, guía de corrección) usando el Grader de la app,
// contra la base LOCAL de Docker. No guarda la corrección en la app: el
// resultado va a un JSON (variante-<nombre>.json), con puntajes por pregunta,
// tokens y costo. Cada llamada sí queda en el registro de ejecuciones local.
//
//   VAR_NAME=base VAR_MODEL=gemini-3.5-flash VAR_RUNS=1 [VAR_EFFORT=medium]
//   [VAR_GUIDE_FILE=...] [VAR_CODES=A1,A2] [VAR_BUDGET_USD=1]
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const LOCAL = "postgresql://postgres:postgres@localhost:5432/examai";
const HITO = process.env.BENCH_DIR!;
const NAME = process.env.VAR_NAME!;
const MODEL = process.env.VAR_MODEL!;
const RUNS = Number(process.env.VAR_RUNS ?? 1);
const BUDGET = Number(process.env.VAR_BUDGET_USD ?? 1);
const ONLY = (process.env.VAR_CODES ?? "").split(",").map((s) => s.trim()).filter(Boolean);
// Evaluación local de donde salen la pauta, las preguntas y las 8 entregas.
const SOURCE_EVAL_FILE = "flujo-gemini-3.5-flash.json";

it(`variante ${NAME}`, async () => {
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
    const { estimateCostUsd, getModel } = await import("@/lib/models");
    const db = await prisma.$queryRaw<Array<{ db: string }>>`select current_database() as db`;
    expect(db[0].db).toBe("examai"); // la de producción se llama "postgres"
    expect(getModel(MODEL)).toBeTruthy();

    const evalId: string = JSON.parse(fs.readFileSync(path.join(HITO, SOURCE_EVAL_FILE), "utf8")).evaluationId;
    const guideFile = process.env.VAR_GUIDE_FILE;
    const guidance = guideFile ? fs.readFileSync(guideFile, "utf8") : null;
    const effort = (process.env.VAR_EFFORT ?? "") as "" | "low" | "medium" | "high";

    const out = path.join(HITO, `variante-${NAME}.json`);
    const state = fs.existsSync(out)
        ? JSON.parse(fs.readFileSync(out, "utf8"))
        : { name: NAME, model: MODEL, effort: effort || null, guideFile: guideFile ?? null, runs: {}, usage: [], costUsd: 0 };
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
            for (let attempt = 1; attempt <= 3; attempt++) {
                const t0 = Date.now();
                try {
                    const prepared = await prepareGrading(evalId, byCode[code]);
                    // Corrección en dos pasos: el "examen" es la transcripción ya hecha (PDF de texto).
                    const studentDir = process.env.VAR_STUDENT_DIR;
                    if (studentDir) {
                        prepared.studentInput = { kind: "document", data: fs.readFileSync(path.join(studentDir, `${code}.pdf`)).toString("base64") };
                        prepared.assessment.aiExtraContext = "El examen adjunto NO es el escaneo original: es una transcripción literal, hecha previamente, de lo que el alumno escribió a mano (las fórmulas van en notación LaTeX). Corrige sobre esa transcripción. \"[tachado]\" marca contenido que el alumno tachó, \"[ilegible]\" lo que no se pudo leer y \"[dudoso]\" una lectura incierta. \"RESULTADO FINAL:\" marca lo que el alumno destacó como respuesta. Antes de dar por correcto un resultado numérico o una matriz, compáralo elemento por elemento con el de la pauta.";
                    }
                    prepared.decision = {
                        ...prepared.decision,
                        model: MODEL,
                        ...(effort ? { thinking: "adaptive" as const, effort } : {}),
                        ...(guidance ? { guidance } : {}),
                    };
                    const result = await runGrading(prepared, {});
                    const names = new Map(prepared.assessment.criteria.map((c) => [c.id, c.name]));
                    state.runs[r][code] = Object.fromEntries(result.questionScores.map((q) => [names.get(q.criteriaId)!, q.score]));
                    state.comments ??= {};
                    (state.comments[r] ??= {})[code] = Object.fromEntries(result.questionScores.map((q) => [names.get(q.criteriaId)!, q.comment]));
                    const cost = estimateCostUsd(result.modelUsed, { promptTokens: result.promptTokens, completionTokens: result.completionTokens, cacheCreationTokens: 0, cacheReadTokens: 0 }) ?? 0;
                    state.costUsd = Number((state.costUsd + cost).toFixed(5));
                    state.usage.push({ run: r, code, in: result.promptTokens, out: result.completionTokens, ms: Date.now() - t0, cost: Number(cost.toFixed(5)), effort: result.effort, thinking: result.thinkingMode, source: result.totalSource });
                    save();
                    console.log(`${NAME} corrida ${r} ${code}: ${result.totalScore} pts, ${((Date.now() - t0) / 1000).toFixed(0)} s, US$${cost.toFixed(4)} (acum. ${state.costUsd})`);
                    break;
                } catch (e) {
                    const msg = (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 150);
                    console.log(`${NAME} corrida ${r} ${code}: ERROR ${msg}`);
                    if (/quota|RESOURCE_EXHAUSTED|credit|billing/i.test(msg)) { stopped = "cuota"; break; }
                    if (attempt < 3 && /503|UNAVAILABLE|overloaded|high demand/i.test(msg)) { await new Promise((x) => setTimeout(x, 30000)); continue; }
                    break;
                }
            }
            if (stopped) break;
        }
    }
    console.log("resumen", NAME, JSON.stringify(Object.fromEntries(Object.entries(state.runs).map(([r, v]) => [r, Object.keys(v as object).length]))), `US$${state.costUsd}`, stopped ?? "");
    await prisma.$disconnect();
}, 3 * 60 * 60 * 1000);
