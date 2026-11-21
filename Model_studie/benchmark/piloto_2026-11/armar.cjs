// Arma un PDF por alumno: AL (P1+P2+P3 con pdfunite) y EDO (fotos JPG → PDF).
const { createRequire } = require("node:module");
const req = createRequire("C:/Users/marti/Desktop/Computacion/SA/sa/package.json");
const sharp = req("sharp");
const fs = require("fs"), path = require("path"), os = require("os"), { execFileSync } = require("child_process");
// Carpeta temporal para pdfunite (no acepta rutas con tildes).
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "armar-"));
const ROOT = "C:/Users/marti/Desktop/Computacion/SA/Pruebas";
const OUT = path.join(ROOT, "armados");
const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\.pdf$/, "").replace(/[^a-z]+/g, " ").trim().split(/\s+/).join("_");
const report = {};

// ── AL ──
for (const prueba of ["1", "2"]) {
  const base = path.join(ROOT, "Pruebas AL 2026-20-20261106T203437Z-1-001/Pruebas AL 2026-20", `recorrección prueba ${prueba}`);
  const outDir = path.join(OUT, `AL_Prueba${prueba}`); fs.mkdirSync(outDir, { recursive: true });
  const rep = report[`AL_Prueba${prueba}`] = { secciones: {}, incompletos: 0, armados: 0 };
  for (const sec of fs.readdirSync(base)) {
    const byKey = new Map();
    for (const q of ["P1", "P2", "P3"]) {
      const d = path.join(base, sec, q); if (!fs.existsSync(d)) continue;
      for (const f of fs.readdirSync(d).filter((f) => /\.pdf$/i.test(f))) {
        const k = norm(f); if (!byKey.has(k)) byKey.set(k, {}); byKey.get(k)[q] = path.join(d, f);
      }
    }
    let ok = 0, inc = 0;
    for (const [k, parts] of byKey) {
      const list = ["P1", "P2", "P3"].filter((q) => parts[q]).map((q) => parts[q]);
      if (list.length < 3) inc++;
      const dest = path.join(outDir, `${sec}__${k}.pdf`);
      if (list.length === 1) fs.copyFileSync(list[0], dest); else {
        const tmp = list.map((f, i) => { const t = path.join(TMP, "u" + i + ".pdf"); fs.copyFileSync(f, t); return t; });
        const tout = path.join(TMP, "uout.pdf");
        execFileSync("pdfunite", [...tmp, tout], { stdio: ["ignore", "ignore", "pipe"] }); fs.copyFileSync(tout, dest);
      }
      ok++;
    }
    rep.secciones[sec] = { alumnos: ok, incompletos: inc }; rep.armados += ok; rep.incompletos += inc;
  }
}

// ── EDO ── (los "(n)" son páginas de otra pregunta con el mismo número: se incluyen todas)
function jpegPdf(pages) {
  const parts = []; const offsets = []; let len = 0;
  const push = (b) => { parts.push(b); len += b.length; };
  const obj = (i, body) => { offsets[i] = len; push(Buffer.from(`${i} 0 obj\n`)); push(Buffer.isBuffer(body) ? body : Buffer.from(body)); push(Buffer.from("\nendobj\n")); };
  push(Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1"));
  const n = pages.length; const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>"); obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
  pages.forEach((p, i) => {
    const pg = 3 + i * 3, img = pg + 1, cont = pg + 2;
    const W = 595, H = Math.round((595 * p.h) / p.w);
    obj(pg, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${img} 0 R >> >> /Contents ${cont} 0 R >>`);
    obj(img, Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.buf.length} >>\nstream\n`), p.buf, Buffer.from("\nendstream")]));
    const c = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`; obj(cont, `<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
  });
  const total = 3 + n * 3; const xref = len;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`; for (let i = 1; i < total; i++) x += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  push(Buffer.from(x + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  return Buffer.concat(parts);
}
(async () => {
  const d = path.join(ROOT, "P1-20261106T203436Z-1-001/P1"); const outDir = path.join(OUT, "EDO_Prueba1"); fs.mkdirSync(outDir, { recursive: true });
  const groups = new Map();
  for (const f of fs.readdirSync(d).filter((f) => /\.jpe?g$/i.test(f))) {
    const m = /^(\d+-[\dkK])_(\d+)(?: \((\d+)\))?\.jpe?g$/i.exec(f); if (!m) { console.log("no reconocido:", "(omitido)"); continue; }
    if (!groups.has(m[1])) groups.set(m[1], []);
    groups.get(m[1]).push({ f, page: +m[2], dup: m[3] ? 1 : 0 });
  }
  let pagesTotal = 0, bytes = 0;
  for (const [rut, list] of groups) {
    list.sort((a, b) => a.dup - b.dup || a.page - b.page);
    const pages = [];
    for (const it of list) {
      const buf = await sharp(path.join(d, it.f)).rotate().resize({ width: 1700, height: 2400, fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).toColourspace("srgb").jpeg({ quality: 82 }).toBuffer();
      const meta = await sharp(buf).metadata(); pages.push({ buf, w: meta.width, h: meta.height });
    }
    const pdf = jpegPdf(pages); fs.writeFileSync(path.join(outDir, `${rut}.pdf`), pdf); pagesTotal += pages.length; bytes += pdf.length;
  }
  report.EDO_Prueba1 = { alumnos: groups.size, paginas: pagesTotal, mb_promedio: +(bytes / groups.size / 1e6).toFixed(2) };
  console.log(JSON.stringify(report, null, 1));
})();
