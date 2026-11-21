// Borra la tinta del corrector (rojo/magenta/morado) de las páginas del piloto y rearma los PDF.
const { createRequire } = require("node:module");
const req = createRequire("C:/Users/marti/Desktop/Computacion/SA/sa/package.json");
const sharp = req("sharp");
const fs = require("fs"), path = require("path");
const S = process.argv[2], R = path.join(S, "raster");
const PIL = "C:/Users/marti/Desktop/Computacion/SA/Pruebas/armados/piloto";
const OUT = "C:/Users/marti/Desktop/Computacion/SA/Pruebas/armados/piloto_limpio";
const EDO_SRC = "C:/Users/marti/Desktop/Computacion/SA/Pruebas/P1-20261106T203436Z-1-001/P1";
const inBand = (h) => h >= 280 || h < 25;
let removedTotal = 0, pixTotal = 0;
async function clean(input) {
  const img = sharp(input).rotate().resize({ width: 1700, height: 2400, fit: "inside", withoutEnlargement: true }).removeAlpha().toColourspace("srgb");
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, C = info.channels;
  const mask = new Uint8Array(W * H);
  for (let p = 0, i = 0; p < W * H; p++, i += C) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (mx < 0.12 || d < 0.08 || d / mx < 0.15) continue;
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360;
    if (inBand(h)) mask[p] = 1;
  }
  // dilatación de 2 px para llevarse el borde antialias del trazo
  const dil = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < H && xx >= 0 && xx < W) dil[yy * W + xx] = 1; }
  let removed = 0;
  for (let p = 0, i = 0; p < W * H; p++, i += C) if (dil[p]) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    // no borrar la tinta azul que toca el trazo del corrector
    const isBlue = b > r + 25 && b > g + 10;
    if (!isBlue) { data[i] = data[i + 1] = data[i + 2] = 255; removed++; }
  }
  removedTotal += removed; pixTotal += W * H;
  const buf = await sharp(data, { raw: { width: W, height: H, channels: C } }).jpeg({ quality: 85 }).toBuffer();
  return { buf, w: W, h: H };
}
function jpegPdf(pages) {
  const parts = []; const offsets = []; let len = 0;
  const push = (b) => { parts.push(b); len += b.length; };
  const obj = (i, body) => { offsets[i] = len; push(Buffer.from(`${i} 0 obj\n`)); push(Buffer.isBuffer(body) ? body : Buffer.from(body)); push(Buffer.from("\nendobj\n")); };
  push(Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1"));
  const n = pages.length; const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>"); obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
  pages.forEach((p, i) => { const pg = 3 + i * 3, img = pg + 1, cont = pg + 2; const Wd = 595, Hd = Math.round((595 * p.h) / p.w);
    obj(pg, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${Wd} ${Hd}] /Resources << /XObject << /Im0 ${img} 0 R >> >> /Contents ${cont} 0 R >>`);
    obj(img, Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.buf.length} >>\nstream\n`), p.buf, Buffer.from("\nendstream")]));
    const c = `q ${Wd} 0 0 ${Hd} 0 0 cm /Im0 Do Q`; obj(cont, `<< /Length ${c.length} >>\nstream\n${c}\nendstream`); });
  const total = 3 + n * 3; const xref = len; let x = `xref\n0 ${total}\n0000000000 65535 f \n`; for (let i = 1; i < total; i++) x += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  push(Buffer.from(x + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)); return Buffer.concat(parts);
}
(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  for (const set of ["AL_Prueba1", "EDO_Prueba1"]) {
    fs.mkdirSync(path.join(OUT, set), { recursive: true });
    for (const f of fs.readdirSync(path.join(PIL, set))) {
      let inputs;
      if (set === "AL_Prueba1") { const base = f.replace(/\.pdf$/, ""); inputs = fs.readdirSync(path.join(R, "AL")).filter((x) => x.startsWith(base + "-")).sort().map((x) => path.join(R, "AL", x)); }
      else { const rut = f.replace(/\.pdf$/, ""); inputs = fs.readdirSync(EDO_SRC).filter((x) => x.startsWith(rut + "_")).map((x) => { const m = /_(\d+)(?: \((\d+)\))?\./.exec(x); return { x, page: +m[1], dup: m[2] ? 1 : 0 }; }).sort((a, b) => a.dup - b.dup || a.page - b.page).map((o) => path.join(EDO_SRC, o.x)); }
      const pages = []; for (const i of inputs) pages.push(await clean(i));
      fs.writeFileSync(path.join(OUT, set, f), jpegPdf(pages));
      if (!fs.existsSync(path.join(S, `antes_despues_${set}.jpg`))) {
        const a = await sharp(inputs[0]).rotate().resize({ height: 900 }).toBuffer(), b = await sharp(pages[0].buf).resize({ height: 900 }).toBuffer();
        const ma = await sharp(a).metadata(), mb = await sharp(b).metadata();
        await sharp({ create: { width: ma.width + mb.width + 20, height: 900, channels: 3, background: "#888" } }).composite([{ input: a, left: 0, top: 0 }, { input: b, left: ma.width + 20, top: 0 }]).jpeg({ quality: 75 }).toFile(path.join(S, `antes_despues_${set}.jpg`));
      }
    }
  }
  console.log("listo; píxeles borrados:", (100 * removedTotal / pixTotal).toFixed(2) + "%");
})();
