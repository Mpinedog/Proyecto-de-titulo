// 09-nov-2026: exporta a JSON las corridas ok de varias sesiones de corrección
// rápida (base local), para analizarlas fuera de la app (p. ej. analizar_antropologia.py).
//
//   node Model_studie/benchmark/exportar_quick.cjs <salida.json> A=<id> B=<id> ...
//
// Solo nombres de archivo (códigos) y puntajes; sin nombres de alumnos.
const { writeFileSync } = require("node:fs");
const { PrismaClient } = require("@prisma/client");

const [out, ...pairs] = process.argv.slice(2);
if (!out || pairs.length === 0) throw new Error("Uso: exportar_quick.cjs <salida.json> CLAVE=<sesión> ...");
const prisma = new PrismaClient();

(async () => {
    const result = {};
    for (const pair of pairs) {
        const [key, id] = pair.split("=");
        const s = await prisma.quickGradingSession.findUniqueOrThrow({ where: { id } });
        const runs = await prisma.quickGradingRun.findMany({
            where: { sessionId: id },
            include: { file: { select: { name: true, transcription: true } } },
            orderBy: { createdAt: "asc" },
        });
        result[key] = {
            id,
            title: s.title,
            subject: s.subject,
            twoStep: s.twoStep,
            runs: runs.map((r) => ({
                file: r.file.name,
                status: r.status,
                error: r.errorMessage,
                grade: r.grade,
                total: r.totalScore,
                max: r.maxScore,
                confidence: r.confidence,
                cost: r.costUsd,
                seconds: r.seconds,
                model: r.model,
                transcriptionMode: r.transcriptionMode,
                transcriptionChars: r.file.transcription ? r.file.transcription.length : null,
                createdAt: r.createdAt,
                questions: r.questionScores,
                feedback: r.generalFeedback,
            })),
        };
        console.log(`${key}: ${runs.length} corridas (${runs.filter((r) => r.status === "ok").length} ok)`);
    }
    writeFileSync(out, JSON.stringify(result));
    await prisma.$disconnect();
})();
