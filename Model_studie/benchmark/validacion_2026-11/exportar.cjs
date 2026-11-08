// 08-nov-2026: vuelca las corridas de sesiones de corrección rápida (base LOCAL) a JSON,
// para analizar.py. Uso: node exportar.cjs <salida.json> AL=<sesión> EDO=<sesión>
// El JSON lleva el nombre de archivo de cada examen (para cruzarlo con la nota humana):
// guardarlo fuera del repo.
const { createRequire } = require("node:module");
const req = createRequire(require("node:path").join(__dirname, "../../../package.json"));
const { PrismaClient } = req("@prisma/client");
const p = new PrismaClient();
(async () => {
  const [out, ...specs] = process.argv.slice(2);
  const res = {};
  for (const [k, sid] of specs.map((a) => a.split("="))) {
    const runs = await p.quickGradingRun.findMany({ where: { sessionId: sid }, include: { file: { select: { name: true } } }, orderBy: { createdAt: "asc" } });
    res[k] = { sesion: sid, corridas: runs.map((r) => ({ archivo: r.file.name, fecha: r.createdAt, estado: r.status, error: r.errorMessage, nota: r.grade, total: r.totalScore, max: r.maxScore,
      puntajes: r.questionScores, modelo: r.model, dosPasos: r.twoStep, transcripcion: r.transcriptionMode, costo: r.costUsd, segundos: r.seconds })) };
  }
  require("fs").writeFileSync(out, JSON.stringify(res, null, 1));
  console.log(Object.entries(res).map(([k, v]) => `${k}: ${v.corridas.length} corridas`).join(", "));
  await p.$disconnect();
})();
