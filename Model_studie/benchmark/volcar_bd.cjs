// Vuelca desde la base LOCAL de Docker todo lo del benchmark: cada versión de
// cada corrección (puntaje por subpregunta) y cada ejecución registrada.
// Sin nombres: los alumnos van como código A1..A8.
// Uso (desde sa/, con DATABASE_URL y DIRECT_URL apuntando a la base local):
//   node <ruta>/volcar_bd.cjs <archivo de salida>
const { PrismaClient } = require("@prisma/client");
const fs = require("fs");
const p = new PrismaClient();

// Evaluación de la demo (Sonnet 4.6): alumnos ficticios asignados a cada examen.
const DEMO = {
    "62930a65": "A1", "5c282977": "A2", "48773299": "A3", "5cea9e74": "A4",
    "4abc2c1a": "A5", "3deafd5c": "A6", "19cee893": "A7", "c37f9ed3": "A8",
};
function codeOf(student) {
    const m = /^alumno\.(a\d)@/.exec(student.email);
    return m ? m[1].toUpperCase() : DEMO[student.id.slice(0, 8)] ?? null;
}

(async () => {
    const db = await p.$queryRaw`select current_database() as db`;
    if (db[0].db !== "examai") throw new Error("no es la base local");

    const assessments = await p.assessment.findMany({
        where: { OR: [{ title: { startsWith: "Prueba 1 — Álgebra Lineal 2026-10" } }, { title: { startsWith: "Demo Hito 1" } }] },
        include: {
            rubricCriteria: { select: { id: true, name: true, maxScore: true } },
            submissions: {
                include: {
                    student: { select: { id: true, email: true } },
                    grading: { include: { versions: { orderBy: { versionNumber: "asc" }, include: { details: true } } } },
                },
            },
        },
    });
    const out = { exportedAt: new Date().toISOString(), evaluations: [], traces: [] };
    const subCode = {};
    for (const a of assessments) {
        const names = Object.fromEntries(a.rubricCriteria.map((c) => [c.id, c.name]));
        const ev = { id: a.id, title: a.title, aiModel: a.aiModel, maxTotalScore: Number(a.maxTotalScore), criteria: a.rubricCriteria.map((c) => ({ name: c.name, max: Number(c.maxScore) })).sort((x, y) => x.name.localeCompare(y.name)), versions: [] };
        for (const s of a.submissions) {
            const code = codeOf(s.student);
            if (!code) continue;
            subCode[s.id] = code;
            for (const v of s.grading?.versions ?? []) {
                ev.versions.push({
                    code, versionNumber: v.versionNumber, model: v.modelUsed, thinking: v.thinkingMode, effort: v.effort,
                    totalScore: Number(v.totalScore), holisticTotalScore: v.holisticTotalScore == null ? null : Number(v.holisticTotalScore),
                    totalSource: v.totalSource, grade: v.grade == null ? null : Number(v.grade), confidence: v.confidenceScore,
                    promptTokens: v.promptTokens, completionTokens: v.completionTokens, executionTimeMs: v.executionTimeMs,
                    createdAt: v.createdAt.toISOString(),
                    scores: Object.fromEntries(v.details.map((d) => [names[d.rubricCriteriaId] ?? d.rubricCriteriaId, Number(d.score)])),
                    comments: Object.fromEntries(v.details.map((d) => [names[d.rubricCriteriaId] ?? d.rubricCriteriaId, d.feedback])),
                });
            }
        }
        out.evaluations.push(ev);
    }
    const ids = new Set(assessments.map((a) => a.id));
    const titles = Object.fromEntries(assessments.map((a) => [a.id, a.title]));
    const traces = await p.evaluationTrace.findMany({
        orderBy: { createdAt: "asc" },
        select: { agentRole: true, modelUsed: true, status: true, errorMessage: true, thinkingMode: true, effort: true, temperature: true, promptTokens: true, completionTokens: true, cacheCreationTokens: true, cacheReadTokens: true, executionTimeMs: true, createdAt: true, assessmentId: true, submissionId: true, notes: true },
    });
    for (const t of traces) {
        if (!t.assessmentId || !ids.has(t.assessmentId)) continue;
        out.traces.push({
            createdAt: t.createdAt.toISOString(), evaluation: titles[t.assessmentId], agent: t.agentRole, model: t.modelUsed, status: t.status,
            code: t.submissionId ? subCode[t.submissionId] ?? null : null,
            thinking: t.thinkingMode, effort: t.effort, temperature: t.temperature,
            promptTokens: t.promptTokens, completionTokens: t.completionTokens, cacheCreationTokens: t.cacheCreationTokens, cacheReadTokens: t.cacheReadTokens,
            executionTimeMs: t.executionTimeMs,
            error: t.errorMessage ? t.errorMessage.replace(/org-[A-Za-z0-9]+/g, "org-…").replace(/\s+/g, " ").slice(0, 200) : null,
        });
    }
    fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
    console.log("evaluaciones", out.evaluations.length, "| versiones", out.evaluations.reduce((s, e) => s + e.versions.length, 0), "| ejecuciones", out.traces.length);
    for (const e of out.evaluations) console.log(" -", e.title, "|", e.aiModel, "| versiones", e.versions.length);
    await p.$disconnect();
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
