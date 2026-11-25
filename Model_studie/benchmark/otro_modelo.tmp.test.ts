// 21-nov-2026: vuelve a corregir una sesión de corrección rápida con OTRO modelo
// corrector (p. ej. Gemini 4 Hydrogen sobre la muestra de validación del 8-nov),
// sobre los mismos archivos, para compararlo con la sesión original.
//
// Copia la sesión (pauta, preguntas, asignatura, prompts) con modelOverride = PT_MODEL
// y copia los archivos sin volver a subirlos (misma fileUrl). En dos pasos, la corrida
// principal REUTILIZA la transcripción guardada (la del transcriptor de producción,
// TRANSCRIBE_MODEL), así la diferencia con la sesión original es solo el corrector;
// las repeticiones transcriben de nuevo, como en la validación del 8-nov.
// Llama a la API (pagada). Solo contra la base LOCAL. Retoma lo que falte.
//
//   PT_SOURCE_SESSION=<id> PT_MODEL=gemini-4-hydrogen PT_TITLE="..." \
//   PT_REPEAT_FILE=<seleccion.json> PT_REPEAT_KEY=AL|EDO PT_REPEATS=2 PT_MAX_USD=8 \
//   npx vitest run --config Model_studie/benchmark/vitest.config.ts otro_modelo
//
// Para retomar, PT_TARGET_SESSION=<id de la copia>. Después, exportar.cjs + analizar.py
// de validacion_2026-11/. Sin nombres ni RUT en este archivo.
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { prisma } from "@/lib/prisma";
import { gradeQuickFile } from "@/lib/quickGradingServer";

test("otro modelo", { timeout: 4 * 60 * 60 * 1000 }, async () => {
    if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) throw new Error("Solo contra la base local");
    const src = process.env.PT_SOURCE_SESSION, model = process.env.PT_MODEL;
    if (!src || !model) throw new Error("Faltan PT_SOURCE_SESSION y PT_MODEL");
    const maxUsd = Number(process.env.PT_MAX_USD ?? 10);
    const reps = Number(process.env.PT_REPEATS ?? 0), repFile = process.env.PT_REPEAT_FILE, repKey = process.env.PT_REPEAT_KEY;
    const repeat = new Set<string>(repFile && repKey ? JSON.parse(readFileSync(repFile, "utf8")).repetir[repKey] : []);

    const s = await prisma.quickGradingSession.findUniqueOrThrow({ where: { id: src } });
    let sid = process.env.PT_TARGET_SESSION;
    if (!sid) {
        const { id: _id, createdAt: _c, updatedAt: _u, criteria, ...rest } = s;
        const copy = await prisma.quickGradingSession.create({
            data: { ...rest, criteria: criteria as object, modelOverride: model, title: process.env.PT_TITLE ?? `${s.title} — ${model}` },
        });
        sid = copy.id;
        const files = await prisma.quickGradingFile.findMany({ where: { sessionId: src }, orderBy: { name: "asc" } });
        await prisma.quickGradingFile.createMany({
            data: files.map((f) => ({ sessionId: sid!, name: f.name, fileUrl: f.fileUrl, sizeBytes: f.sizeBytes,
                transcription: f.transcription, transcriptionModel: f.transcriptionModel, transcribedAt: f.transcribedAt })),
        });
        console.log(`sesión nueva: ${sid} (${files.length} archivos)`);
    }

    const files = await prisma.quickGradingFile.findMany({ where: { sessionId: sid }, orderBy: { name: "asc" } });
    let cost = 0, done = 0, failed = 0;
    // Primero la corrida principal de todos, después las repeticiones.
    for (const phase of ["principal", "repeticiones"] as const) {
        for (const f of files) {
            const want = phase === "principal" ? 1 : repeat.has(f.name) ? 1 + reps : 1;
            let ok = await prisma.quickGradingRun.count({ where: { fileId: f.id, status: "ok" } });
            let tries = 0;
            while (ok < want && tries < 2) {
                if (cost >= maxUsd) throw new Error(`Tope de gasto del script (US$ ${maxUsd}) alcanzado; retomar con PT_TARGET_SESSION=${sid}`);
                tries++;
                await gradeQuickFile(sid, f.id, { retranscribe: phase === "repeticiones" }, s.createdById!);
                const run = await prisma.quickGradingRun.findFirst({ where: { fileId: f.id }, orderBy: { createdAt: "desc" } });
                cost += run?.costUsd ?? 0;
                if (run?.status === "ok") { ok++; done++; tries = 0; }
                else {
                    failed++;
                    // Sin el nombre del archivo: en EDO los nombres llevan el RUT.
                    console.log(`falla en el archivo ${files.indexOf(f) + 1}: ${run?.errorMessage?.slice(0, 120)}`);
                    if (/tope de gasto|saldo|clave|cuota/i.test(run?.errorMessage ?? "")) throw new Error(run!.errorMessage!);
                }
            }
        }
        console.log(`${phase}: ${done} corridas ok, ${failed} fallidas, US$ ${cost.toFixed(3)}`);
    }
    console.log(`listo: sesión ${sid}, US$ ${cost.toFixed(3)}`);
    await prisma.$disconnect();
});
