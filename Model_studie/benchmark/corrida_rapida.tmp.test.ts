// 09-nov-2026: corrida de una asignatura nueva en la corrección rápida, desde la
// terminal (primer caso: Antropología Médica, lote «3 de 3», 20 exámenes).
//
// Hace lo mismo que /admin/correccion-rapida, en la base LOCAL y con las
// funciones de producción: crea la sesión con la pauta, la lee con el Agente de
// pauta (preguntas, puntaje y asignatura), fija el % de aprobación y corrige
// cada PDF con gradeQuickFile (Router → Ingesta si la ruta la pide → Grader).
// Llama a la API del modelo de la ruta (pagada).
//
// Dos fases, para revisar las preguntas antes de gastar en la corrección:
//
//   1) Preparar: crea la sesión y lee la pauta. Imprime el id, la asignatura y
//      las preguntas con su puntaje.
//      QG_PAUTA=<pauta.pdf> QG_TITLE="Antropología Médica 2026-02 (lote 3)" \
//      QG_PASSING_PCT=60 [QG_SUBJECT=general] [QG_EXPECT_MAX=45] \
//      npx vitest run --config Model_studie/benchmark/vitest.config.ts corrida_rapida
//
//   2) Corregir: sube los PDF de la carpeta y corrige cada uno una vez.
//      Retoma: los archivos ya subidos con una corrida ok no se repiten.
//      QG_SESSION=<id> QG_DIR=<carpeta con PDF> [QG_LIMIT=1] [QG_BUDGET_USD=1] [QG_REPEATS=0] \
//      npx vitest run --config Model_studie/benchmark/vitest.config.ts corrida_rapida
//
// Los nombres de archivo deben ser códigos (p. ej. ANT3_01.pdf), no nombres de
// alumnos. Sin nombres ni RUT en este archivo.
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "vitest";
import { prisma } from "@/lib/prisma";
import { maxTotal, parseCriteria } from "@/lib/quickGrading";
import { gradeQuickFile, quickRoute, readQuickPauta } from "@/lib/quickGradingServer";
import { QUICK_FOLDER, saveUpload } from "@/lib/storage";

const env = process.env;

function localOnly() {
    if (!/localhost|127\.0\.0\.1/.test(env.DATABASE_URL ?? "")) throw new Error("Solo contra la base local");
}

async function adminId(): Promise<string> {
    const admin = await prisma.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } });
    if (!admin) throw new Error("No hay un usuario ADMIN en la base local");
    return admin.id;
}

test("preparar sesión", { timeout: 10 * 60 * 1000 }, async () => {
    if (!env.QG_PAUTA || env.QG_SESSION) return;
    localOnly();
    const userId = await adminId();
    const name = basename(env.QG_PAUTA);
    const fileUrl = await saveUpload(QUICK_FOLDER, name, readFileSync(env.QG_PAUTA));
    const created = await prisma.quickGradingSession.create({
        data: {
            title: env.QG_TITLE ?? name.replace(/\.pdf$/i, ""),
            pautaName: name,
            pautaFileUrl: fileUrl,
            createdById: userId,
            passingPct: Number(env.QG_PASSING_PCT ?? 50),
            // Asignatura fijada a mano: readQuickPauta la respeta.
            ...(env.QG_SUBJECT ? { subject: env.QG_SUBJECT, subjectSource: "profesor" } : {}),
        },
    });
    const s = await readQuickPauta(created.id, userId);
    const criteria = parseCriteria(s.criteria);
    const decision = await quickRoute(s);
    console.log(`sesión: ${s.id}`);
    console.log(`asignatura: ${s.subject} (${s.subjectSource}) — ${s.subjectReason ?? ""}`);
    console.log(`ruta: ${decision.model}, ${decision.twoStep ? "dos pasos" : "un paso"}, temperatura ${decision.temperature ?? "—"}; aprobación ${s.passingPct} %`);
    console.log(`pauta leída con ${s.pautaModel ?? "—"} (US$ ${(s.pautaCostUsd ?? 0).toFixed(4)})${s.pautaError ? ` — aviso: ${s.pautaError}` : ""}`);
    for (const c of criteria) console.log(`  ${c.id}  ${c.maxScore} pts  ${c.name}`);
    console.log(`total: ${maxTotal(criteria)} pts en ${criteria.length} preguntas`);
    if (env.QG_EXPECT_MAX && Math.abs(maxTotal(criteria) - Number(env.QG_EXPECT_MAX)) > 1e-6) {
        console.log(`⚠ el total no calza con ${env.QG_EXPECT_MAX}: revisar las preguntas en /admin/correccion-rapida antes de corregir`);
    }
    await prisma.$disconnect();
});

test("corregir", { timeout: 2 * 60 * 60 * 1000 }, async () => {
    const sid = env.QG_SESSION, dir = env.QG_DIR;
    if (!sid) return;
    if (!dir) throw new Error("Falta QG_DIR");
    localOnly();
    const s = await prisma.quickGradingSession.findUniqueOrThrow({ where: { id: sid } });
    const userId = s.createdById ?? (await adminId());
    const budget = Number(env.QG_BUDGET_USD ?? 1);
    const reps = Number(env.QG_REPEATS ?? 0);
    const names = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".pdf")).sort().slice(0, Number(env.QG_LIMIT ?? Infinity));
    let cost = 0, ok = 0, failed = 0;
    for (const name of names) {
        let file = await prisma.quickGradingFile.findFirst({ where: { sessionId: sid, name } });
        if (!file) {
            const bytes = readFileSync(join(dir, name));
            const fileUrl = await saveUpload(QUICK_FOLDER, name, bytes);
            file = await prisma.quickGradingFile.create({ data: { sessionId: sid, name, fileUrl, sizeBytes: bytes.length } });
        }
        let done = await prisma.quickGradingRun.count({ where: { fileId: file.id, status: "ok" } });
        while (done < 1 + reps) {
            if (cost >= budget) {
                console.log(`tope de US$ ${budget} alcanzado: se detiene (retomar con el mismo comando)`);
                await prisma.$disconnect();
                return;
            }
            const run = await gradeQuickFile(sid, file.id, { retranscribe: true }, userId);
            cost += run.costUsd ?? 0;
            if (run.status === "ok") {
                done++; ok++;
                const qs = (run.questionScores as Array<{ score: number | null; maxScore: number }>).map((q) => `${q.score ?? "—"}/${q.maxScore}`).join(" ");
                console.log(`${name}: nota ${run.grade} (${run.totalScore}/${run.maxScore}) [${qs}] US$ ${(run.costUsd ?? 0).toFixed(4)}, ${run.seconds?.toFixed(0)} s`);
            } else {
                failed++;
                console.log(`${name}: falla — ${run.errorMessage}`);
                if (/tope de gasto|saldo|clave/.test(run.errorMessage ?? "")) throw new Error(run.errorMessage!);
                break;
            }
        }
    }
    console.log(`listo: ${ok} corridas ok, ${failed} fallidas, US$ ${cost.toFixed(3)} — sesión ${sid}`);
    await prisma.$disconnect();
});
