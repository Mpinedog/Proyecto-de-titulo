// Script de medición (ver README.md de esta carpeta).
// Corre repeticiones del benchmark con el mismo servicio de corrección de la
// app (prepareGrading → runGrading → saveGrading), sin servidor web, contra la
// base LOCAL de Docker. Nunca contra producción: las URLs se fijan acá.
//
//   BENCH_MODEL=gemini-3.5-flash BENCH_RUNS=3 npx vitest run src/lib/bench.tmp.test.ts
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const LOCAL = "postgresql://postgres:postgres@localhost:5432/examai";
const HITO = process.env.BENCH_DIR!;
const MODEL = process.env.BENCH_MODEL!;
const RUNS = Number(process.env.BENCH_RUNS ?? 3);
const PAUSE_MS = Number(process.env.BENCH_PAUSE_MS ?? 13000); // 13 s: nivel gratuito de Gemini (5 por minuto)
// 03-nov-2026: BENCH_FRESH_TRANSCRIPTION=1 borra la transcripción guardada de la
// entrega (base local) antes de cada corrección, para que en dos pasos cada
// corrida vuelva a transcribir el examen en vez de reutilizar la misma lectura.
const FRESH = process.env.BENCH_FRESH_TRANSCRIPTION === "1";

it(`benchmark sin semilla ${MODEL}`, async () => {
    process.env.DATABASE_URL = LOCAL;
    process.env.DIRECT_URL = LOCAL;
    delete process.env.STAGE;
    const env = fs.readFileSync(".env", "utf8");
    for (const k of ["GEMINI_API_KEY", "STORAGE_DRIVER", "S3_BUCKET", "AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) {
        const m = new RegExp(`^${k}=["']?([^"'\\r\\n#]+)`, "m").exec(env);
        if (m) process.env[k] = m[1].trim();
    }

    const { prisma } = await import("@/lib/prisma");
    const { prepareGrading, runGrading, saveGrading } = await import("@/lib/gradingService");
    const db = await prisma.$queryRaw<Array<{ db: string; host: string | null }>>`select current_database() as db, host(inet_server_addr()) as host`;
    expect(db[0].db).toBe("examai"); // la de producción se llama "postgres"

    const flow = JSON.parse(fs.readFileSync(path.join(HITO, `flujo-${MODEL}.json`), "utf8"));
    const evalId: string = flow.evaluationId;
    const out = path.join(HITO, `bench-${MODEL}.json`);
    const state = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : { model: MODEL, evaluationId: evalId, runs: {} };
    const save = () => fs.writeFileSync(out, JSON.stringify(state, null, 2));

    const assessment = await prisma.assessment.findUniqueOrThrow({ where: { id: evalId }, select: { aiModel: true, title: true } });
    expect(assessment.aiModel).toBe(MODEL);

    async function submissions() {
        const subs = await prisma.submission.findMany({
            where: { assessmentId: evalId },
            include: { student: { select: { email: true } }, grading: { include: { gradingDetails: { include: { rubricCriteria: { select: { name: true } } } } } } },
        });
        const byCode: Record<string, { id: string; scores: Record<string, number> | null }> = {};
        for (const s of subs) {
            const m = /^alumno\.(a\d)@/.exec(s.student.email);
            if (!m) continue;
            const details = s.grading?.gradingDetails ?? [];
            byCode[m[1].toUpperCase()] = {
                id: s.id,
                scores: details.length ? Object.fromEntries(details.map((d) => [d.rubricCriteria.name, Number(d.aiScore)])) : null,
            };
        }
        return byCode;
    }

    // 03-nov-2026: copia de bench.tmp.test.ts que NO toma como corrida 1 lo que
    // ya está corregido (eso era otra configuración): todas las corridas son nuevas.
    const current = await submissions();

    let stopped: string | null = null;
    const codes = Object.keys(current).sort();
    for (let r = 1; r <= RUNS && !stopped; r++) {
        state.runs[r] ??= {};
        for (const code of codes) {
            if (state.runs[r][code]) continue;
            const t0 = Date.now();
            for (let attempt = 1; attempt <= 4; attempt++) {
            try {
                if (FRESH) {
                    await prisma.submission.update({
                        where: { id: current[code].id },
                        data: { transcription: null, transcriptionFileUrl: null, transcriptionModel: null, transcribedAt: null, transcriptionEditedAt: null, transcriptionEditedById: null },
                    });
                }
                const prepared = await prepareGrading(evalId, current[code].id);
                const result = await runGrading(prepared, {});
                await saveGrading(prepared, result, Date.now() - t0);
                state.runs[r][code] = (await submissions())[code].scores;
                save();
                console.log(`corrida ${r} ${code}: ok ${((Date.now() - t0) / 1000).toFixed(0)} s, total ${result.totalScore}`);
            } catch (e) {
                const msg = (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 140);
                console.log(`corrida ${r} ${code}: ERROR ${msg}`);
                if (/quota|RESOURCE_EXHAUSTED|credit|billing/i.test(msg)) { stopped = "cuota"; break; }
                // Saturación del proveedor: esperar y reintentar (hasta 4 veces).
                if (attempt < 4 && /503|UNAVAILABLE|overloaded|high demand/i.test(msg)) { await new Promise((x) => setTimeout(x, 45000)); continue; }
            }
            break;
            }
            if (stopped) break;
            await new Promise((x) => setTimeout(x, PAUSE_MS));
        }
    }
    console.log("resumen", MODEL, JSON.stringify(Object.fromEntries(Object.entries(state.runs).map(([r, v]) => [r, Object.keys(v as object).length]))), stopped ?? "");
    await prisma.$disconnect();
}, 3 * 60 * 60 * 1000);
