const { createRequire } = require("node:module");
const req = createRequire("C:/Users/marti/Desktop/Computacion/SA/sa/package.json");
const { PrismaClient } = req("@prisma/client"); const p = new PrismaClient();
const RX = /correct(or|ora) (humano|marc|anot)|anotaci[oó]n(es)? (en|del|de) (rojo|tinta|color)|tinta roja|en rojo|marcas? (de|del) (corrector|correcci)|puntaje (anotado|escrito)|nota (anotada|escrita)|ya (est[aá]|viene) corregid|\d(\.\d)?\s*\/\s*6/i;
(async () => {
  for (const sid of process.argv.length > 2 ? process.argv.slice(2) : ["9e335712-d2dd-4f59-aef9-9cd2d55f7138", "b853ade1-90ab-4672-ba16-a266e5188c1f"]) {
    const runs = await p.quickGradingRun.findMany({ where: { sessionId: sid }, select: { reasoning: true, generalFeedback: true, questionScores: true, ingestaTraceId: true, graderTraceId: true } });
    let hits = 0; const ej = [];
    for (const r of runs) {
      const txt = [r.reasoning, r.generalFeedback, ...(r.questionScores || []).map((q) => q.comment)].join("\n");
      const m = txt.match(RX); if (m) { hits++; const i = txt.search(RX); ej.push(txt.slice(Math.max(0, i - 120), i + 120).replace(/\s+/g, " ")); }
    }
    // transcripciones (dos pasos): ¿copian las marcas del corrector?
    const ids = runs.map((r) => r.ingestaTraceId).filter(Boolean);
    const tr = ids.length ? await p.evaluationTrace.findMany({ where: { id: { in: ids } }, select: { rawResponse: true } }) : [];
    const trHits = tr.filter((t) => /\b\d(\.\d)?\s*\/\s*6\b|tinta roja|en rojo|marca(s)? del corrector|anotaci[oó]n(es)? (en|de) (otro color|rojo)/i.test(t.rawResponse || "")).length;
    console.log(JSON.stringify({ sesion: sid.slice(0, 8), corridas: runs.length, menciones_en_correccion: hits, transcripciones: tr.length, transcripciones_con_marcas: trHits, ejemplos: ej.slice(0, 3) }, null, 1));
  }
  await p.$disconnect();
})().catch((e) => { console.error(e.message.slice(0, 300)); process.exit(1); });
