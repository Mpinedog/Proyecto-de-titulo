const { createRequire } = require("node:module");
const req = createRequire("C:/Users/marti/Desktop/Computacion/SA/sa/package.json");
const { PrismaClient } = req("@prisma/client"); const p = new PrismaClient();
const fs = require("fs"), path = require("path");
const sel = JSON.parse(fs.readFileSync("C:/Users/marti/Desktop/Computacion/SA/Pruebas/armados/piloto/seleccion.json", "utf8"));
const SESS = process.argv.length > 2 ? Object.fromEntries(process.argv.slice(2).map((a) => a.split("="))) : { AL: "b853ade1-90ab-4672-ba16-a266e5188c1f", EDO: "9e335712-d2dd-4f59-aef9-9cd2d55f7138" };
const out = {};
(async () => {
  for (const [k, sid] of Object.entries(SESS)) {
    const runs = await p.quickGradingRun.findMany({ where: { sessionId: sid }, include: { file: { select: { name: true } } }, orderBy: { createdAt: "asc" } });
    const qs = k === "AL" ? ["P1", "P2", "P3"] : ["P1", "P2"];
    const rows = [];
    const last = new Map(); for (const r of runs) last.set(r.fileId, r);
    for (const r of last.values()) {
      const h = sel[k].find((d) => path.basename(d.archivo) === r.file.name);
      const ai = Object.fromEntries(qs.map((q) => [q, (r.questionScores || []).filter((s) => s.name.split(".")[0] === q).reduce((a, s) => a + Number(s.score), 0)]));
      const hum = Object.fromEntries(qs.map((q) => [q, Number(k === "AL" ? h.recorr_P1 && h["recorr_" + q] : h["nota_" + q]) - 1]));
      const humGrade = Number(k === "AL" ? h.recorr_final : h.nota_final);
      rows.push({ id: `${k}${rows.length + 1}`, status: r.status, err: r.errorMessage?.slice(0, 120), ai, hum, aiGrade: r.grade, humGrade, cost: r.costUsd, secs: r.seconds, mode: r.transcriptionMode, twoStep: r.twoStep });
    }
    const ok = rows.filter((r) => r.status === "ok");
    const mae = (f) => ok.reduce((a, r) => a + Math.abs(f(r)), 0) / ok.length, bias = (f) => ok.reduce((a, r) => a + f(r), 0) / ok.length;
    const perQ = Object.fromEntries(qs.map((q) => [q, { mae: +mae((r) => r.ai[q] - r.hum[q]).toFixed(2), sesgo: +bias((r) => r.ai[q] - r.hum[q]).toFixed(2) }]));
    const exact = ok.reduce((a, r) => a + qs.filter((q) => Math.abs(r.ai[q] - r.hum[q]) < 0.05).length, 0);
    const aprob = (g) => g >= 4;
    out[k] = { corridas: rows.length, ok: ok.length, errores: rows.filter((r) => r.status !== "ok").map((r) => r.err),
      costo_total: +rows.reduce((a, r) => a + (r.cost ?? 0), 0).toFixed(4), costo_por_alumno: +(rows.reduce((a, r) => a + (r.cost ?? 0), 0) / rows.length).toFixed(4), seg_prom: +(rows.reduce((a, r) => a + r.secs, 0) / rows.length).toFixed(1),
      por_pregunta_pts_sobre_6: perQ, preguntas_identicas: `${exact}/${ok.length * qs.length}`,
      nota_mae: +mae((r) => r.aiGrade - r.humGrade).toFixed(2), nota_sesgo: +bias((r) => r.aiGrade - r.humGrade).toFixed(2),
      aprobacion_coincide: `${ok.filter((r) => aprob(r.aiGrade) === aprob(r.humGrade)).length}/${ok.length}`,
      detalle: ok.map((r) => `${r.id}: IA ${qs.map((q) => r.ai[q].toFixed(1)).join("/")} (nota ${r.aiGrade?.toFixed(1)}) · humano ${qs.map((q) => r.hum[q].toFixed(1)).join("/")} (nota ${r.humGrade.toFixed(1)})`) };
  }
  console.log(JSON.stringify(out, null, 1));
  await p.$disconnect();
})();
