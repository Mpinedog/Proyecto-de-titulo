// AL: une P1+P2+P3 por alumno emparejando cada archivo con la lista de la planilla.
const { createRequire } = require("node:module");
const req = createRequire("C:/Users/marti/Desktop/Computacion/SA/sa/package.json");
const XLSX = req("xlsx");
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const ROOT = "C:/Users/marti/Desktop/Computacion/SA/Pruebas";
const AL = path.join(ROOT, "Pruebas AL 2026-20-20261106T203437Z-1-001");
const TMP = process.argv[2];
const clean = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length);
const wb = XLSX.readFile(path.join(AL, "Notas Pruebas AL 2026-20.xlsx"));
const sheet = (n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, blankrows: false }).slice(2).filter((r) => typeof r[0] === "number");
const roster = sheet("Prueba 1").map((r) => { const [a1, a2, nom] = String(r[3]).split("/"); return { n: r[0], nrc: r[1], rut: String(r[2]), a1: clean(a1), a2: clean(a2 ?? ""), noms: clean(nom ?? "").split(" ").filter(Boolean) }; });
function match(fileTokens, pref = []) {
  let best = null, second = 0;
  for (const s of roster) {
    const toks = [s.a1, s.a2, ...s.noms].filter(Boolean).flatMap((t) => t.split(" "));
    const per = fileTokens.map((t) => Math.max(...toks.map((r) => sim(t, r))));
    const surname = Math.max(...fileTokens.map((t) => Math.max(...s.a1.split(" ").map((a) => sim(t, a)))));
    const score = 0.5 * surname + 0.5 * (per.reduce((x, y) => x + y, 0) / per.length) + (pref.includes(s.nrc) ? 0.05 : 0);
    if (!best || score > best.score) { second = best ? best.score : 0; best = { s, score }; } else if (score > second) second = score;
  }
  return { ...best, margin: best.score - second };
}
const out = [];
for (const prueba of ["1", "2"]) {
  const base = path.join(AL, "Pruebas AL 2026-20", `recorrección prueba ${prueba}`);
  const grades = new Map(sheet(`Prueba ${prueba}`).map((r) => [String(r[2]), r]));
  const regraded = new Map(sheet(`Prueba ${prueba} Recorregida`).map((r) => [String(r[2]), r]));
  const outDir = path.join(ROOT, "armados", `AL_Prueba${prueba}`); fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
  const groups = new Map(); const dudosos = [];
  const secNrc = {};
  for (const sec of fs.readdirSync(base)) { const votes = {}; for (const q of ["P1", "P2", "P3"]) { const d = path.join(base, sec, q); if (!fs.existsSync(d)) continue; for (const f of fs.readdirSync(d).filter((f) => /.pdf$/i.test(f))) { const m = match(clean(f.replace(/.pdf$/i, "")).split(" ").filter((t) => t.length > 1)); if (m.score >= 0.9 && m.margin >= 0.1) votes[m.s.nrc] = (votes[m.s.nrc] || 0) + 1; } } const tot = Object.values(votes).reduce((a, b) => a + b, 0); secNrc[sec] = Object.keys(votes).filter((k) => votes[k] >= 0.05 * tot).map(Number); }
  console.log("NRC por sección (prueba " + prueba + "):", JSON.stringify(secNrc));
  for (const sec of fs.readdirSync(base)) for (const q of ["P1", "P2", "P3"]) {
    const d = path.join(base, sec, q); if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).filter((f) => /\.pdf$/i.test(f))) {
      const toks = clean(f.replace(/\.pdf$/i, "")).split(" ").filter((t) => t.length > 1);
      const m = match(toks, secNrc[sec]);
      if (m.score < 0.75 || m.margin < 0.05) dudosos.push({ prueba, sec, q, archivo: f, score: +m.score.toFixed(2), margin: +m.margin.toFixed(2) });
      const key = m.s.rut; if (!groups.has(key)) groups.set(key, { s: m.s, sec, parts: {}, minScore: 1 });
      const g = groups.get(key); if (g.parts[q]) dudosos.push({ prueba, sec, q, archivo: f, motivo: "pregunta repetida para el mismo alumno" }); else g.parts[q] = path.join(d, f);
      g.minScore = Math.min(g.minScore, m.score);
    }
  }
  for (const [rut, g] of groups) {
    const list = ["P1", "P2", "P3"].filter((q) => g.parts[q]);
    const name = `${g.sec}__${g.s.a1.replace(/ /g, "_")}_${g.s.a2.replace(/ /g, "_")}_${g.s.noms[0] ?? ""}.pdf`;
    const tmp = list.map((q, i) => { const t = path.join(TMP, `u${i}.pdf`); fs.copyFileSync(g.parts[q], t); return t; });
    if (tmp.length === 1) fs.copyFileSync(tmp[0], path.join(outDir, name)); else { execFileSync("pdfunite", [...tmp, path.join(TMP, "uout.pdf")], { stdio: ["ignore", "ignore", "pipe"] }); fs.copyFileSync(path.join(TMP, "uout.pdf"), path.join(outDir, name)); }
    const o = grades.get(rut), r = regraded.get(rut);
    out.push({ prueba: `AL${prueba}`, archivo: `AL_Prueba${prueba}/${name}`, seccion: g.sec, nrc: g.s.nrc, rut, preguntas: list.join("+"), score_min: +g.minScore.toFixed(2),
      nota_P1: o?.[4], nota_P2: o?.[5], nota_P3: o?.[6], nota_final: o?.[7], recorr_P1: r?.[4], recorr_P2: r?.[5], recorr_P3: r?.[6], recorr_final: r?.[7] });
  }
  console.log(`AL Prueba ${prueba}: ${groups.size} alumnos armados; completos (3 preguntas) ${[...groups.values()].filter((g) => Object.keys(g.parts).length === 3).length}; dudosos ${dudosos.length}`);
  fs.writeFileSync(path.join(ROOT, "armados", `dudosos_AL_Prueba${prueba}.json`), JSON.stringify(dudosos, null, 1));
}
// EDO: notas desde la planilla, por RUT del nombre del archivo
const edo = XLSX.utils.sheet_to_json(XLSX.readFile(path.join(ROOT, "P1-20261106T203436Z-1-001/Notas_EDO_2026-20.xlsx")).Sheets["PRUEBA 1"], { header: 1, blankrows: false }).slice(2).filter((r) => typeof r[0] === "number");
const normRut = (s) => String(s).replace(/[^0-9kK]/g, "").toUpperCase();
const edoMap = new Map(edo.map((r) => [normRut(r[1]), r]));
let sinNota = 0;
for (const f of fs.readdirSync(path.join(ROOT, "armados/EDO_Prueba1"))) {
  const rut = f.replace(/\.pdf$/, ""); const r = edoMap.get(normRut(rut)); if (!r) sinNota++;
  out.push({ prueba: "EDO1", archivo: `EDO_Prueba1/${f}`, seccion: "", nrc: "", rut, preguntas: "P1+P2", score_min: 1, nota_P1: r?.[3], nota_P2: r?.[4], nota_P3: "", nota_final: r?.[5], recorr_P1: "", recorr_P2: "", recorr_P3: "", recorr_final: "" });
}
console.log(`EDO Prueba 1: ${fs.readdirSync(path.join(ROOT, "armados/EDO_Prueba1")).length} PDF; sin nota en la planilla: ${sinNota}`);
const cols = Object.keys(out[0]);
fs.writeFileSync(path.join(ROOT, "armados", "notas_humanas.csv"), "\uFEFF" + [cols.join(";"), ...out.map((o) => cols.map((c) => o[c] ?? "").join(";"))].join("\n"));
