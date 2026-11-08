// 08-nov-2026: vuelve a corregir el piloto de Álgebra Lineal con la nota del
// corrector tapada (tapar_nota.py), con la misma configuración que la sesión
// «Piloto limpio AL 2026-20 Prueba 1» (misma pauta, preguntas y ruta).
//
// Crea en la base LOCAL una sesión de corrección rápida nueva, sube los PDF
// tapados y corrige cada uno con gradeQuickFile (el pipeline de producción).
// Llama a la API de Gemini (pagada): unos US$ 0,03 por examen en dos pasos.
//
//   PT_SOURCE_SESSION=<id de la sesión a copiar> PT_DIR=<carpeta con los PDF tapados> \
//   PT_TITLE="Piloto tapado AL 2026-20 Prueba 1" \
//   npx vitest run --config Model_studie/benchmark/vitest.config.ts piloto_tapado
//
// Repeticiones (consistencia): PT_REPEAT_FILE=<seleccion.json> PT_REPEAT_KEY=AL|EDO PT_REPEATS=2
// vuelve a corregir, con transcripción nueva, los archivos de seleccion.json → repetir[KEY].
//
// Después: node Model_studie/benchmark/piloto_2026-11/comparar.cjs AL=<sesión nueva>
// y contam.cjs <sesión nueva>. Sin nombres ni RUT en este archivo.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "vitest";
import { prisma } from "@/lib/prisma";
import { gradeQuickFile } from "@/lib/quickGradingServer";
import { QUICK_FOLDER, saveUpload } from "@/lib/storage";

// Retomar (08-nov-2026): PT_RESUME_SESSION=<id> PT_REPEAT_FILE=... PT_REPEAT_KEY=... PT_REPEATS=2
// vuelve a corregir solo lo que falta en esa sesión: los archivos sin ninguna corrida ok y,
// para los de repetir[KEY], las corridas ok que falten hasta llegar a 1 + PT_REPEATS.
test("retomar sesión", { timeout: 60 * 60 * 1000 }, async () => {
    const sid = process.env.PT_RESUME_SESSION;
    if (!sid) return;
    if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) throw new Error("Solo contra la base local");
    const s = await prisma.quickGradingSession.findUniqueOrThrow({ where: { id: sid } });
    const reps = Number(process.env.PT_REPEATS ?? 0), repFile = process.env.PT_REPEAT_FILE, repKey = process.env.PT_REPEAT_KEY;
    const repeat = new Set<string>(repFile && repKey ? JSON.parse(readFileSync(repFile, "utf8")).repetir[repKey] : []);
    const files = await prisma.quickGradingFile.findMany({ where: { sessionId: sid }, orderBy: { name: "asc" } });
    let cost = 0, done = 0, failed = 0;
    for (const f of files) {
        const want = repeat.has(f.name) ? 1 + reps : 1;
        let ok = await prisma.quickGradingRun.count({ where: { fileId: f.id, status: "ok" } });
        while (ok < want) {
            await gradeQuickFile(sid, f.id, { retranscribe: true }, s.createdById!);
            const run = await prisma.quickGradingRun.findFirst({ where: { fileId: f.id }, orderBy: { createdAt: "desc" } });
            cost += run?.costUsd ?? 0;
            if (run?.status === "ok") { ok++; done++; } else { failed++; console.log(`falla: ${run?.errorMessage}`); if (/tope de gasto|saldo|clave/.test(run?.errorMessage ?? "")) throw new Error(run!.errorMessage!); break; }
        }
    }
    console.log(`retomada: ${done} corridas nuevas ok, ${failed} fallidas, US$ ${cost.toFixed(3)}`);
    await prisma.$disconnect();
});

test("piloto tapado", { timeout: 60 * 60 * 1000 }, async () => {
    const src = process.env.PT_SOURCE_SESSION, dir = process.env.PT_DIR;
    if (process.env.PT_RESUME_SESSION) return;
    if (!src || !dir) throw new Error("Faltan PT_SOURCE_SESSION y PT_DIR");
    if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) throw new Error("Solo contra la base local");
    const s = await prisma.quickGradingSession.findUniqueOrThrow({ where: { id: src } });
    const { id: _id, createdAt: _c, updatedAt: _u, criteria, ...rest } = s;
    const session = await prisma.quickGradingSession.create({
        data: { ...rest, criteria: criteria as object, title: process.env.PT_TITLE ?? `${s.title} (tapado)` },
    });
    console.log("sesión nueva:", session.id);
    const files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".pdf")).sort();
    let cost = 0;
    for (const [i, name] of files.entries()) {
        const bytes = readFileSync(join(dir, name));
        const fileUrl = await saveUpload(QUICK_FOLDER, name, bytes);
        const file = await prisma.quickGradingFile.create({ data: { sessionId: session.id, name, fileUrl, sizeBytes: bytes.length } });
        await gradeQuickFile(session.id, file.id, { retranscribe: true }, s.createdById!);
        const run = await prisma.quickGradingRun.findFirst({ where: { fileId: file.id }, orderBy: { createdAt: "desc" } });
        cost += run?.costUsd ?? 0;
        console.log(`examen ${i}: ${run?.status} nota ${run?.grade ?? "—"} (${run?.transcriptionMode ?? "un paso"}, US$ ${(run?.costUsd ?? 0).toFixed(4)})`);
    }
    const repFile = process.env.PT_REPEAT_FILE, repKey = process.env.PT_REPEAT_KEY, reps = Number(process.env.PT_REPEATS ?? 0);
    if (repFile && repKey && reps > 0) {
        const names: string[] = JSON.parse(readFileSync(repFile, "utf8")).repetir[repKey];
        const fs = await prisma.quickGradingFile.findMany({ where: { sessionId: session.id, name: { in: names } } });
        if (fs.length !== names.length) throw new Error(`Repeticiones: se esperaban ${names.length} archivos y hay ${fs.length}`);
        for (let k = 0; k < reps; k++) for (const f of fs) {
            await gradeQuickFile(session.id, f.id, { retranscribe: true }, s.createdById!);
            const run = await prisma.quickGradingRun.findFirst({ where: { fileId: f.id }, orderBy: { createdAt: "desc" } });
            cost += run?.costUsd ?? 0;
        }
        console.log(`repeticiones: ${fs.length} exámenes × ${reps}`);
    }
    console.log(`listo: ${files.length} exámenes, US$ ${cost.toFixed(3)}, sesión ${session.id}`);
    await prisma.$disconnect();
});
