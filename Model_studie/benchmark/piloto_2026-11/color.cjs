const { createRequire } = require("node:module");
const sharp = createRequire("C:/Users/marti/Desktop/Computacion/SA/sa/package.json")("sharp");
const fs = require("fs"), path = require("path"); const D = process.argv[2];
(async () => { const per = {};
 for (const f of fs.readdirSync(D).sort()) { const { data, info } = await sharp(path.join(D, f)).resize({ width: 600 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let ink = 0, red = 0, blue = 0; for (let i = 0; i < data.length; i += 3) { const r = data[i], g = data[i+1], b = data[i+2]; const mx = Math.max(r,g,b), mn = Math.min(r,g,b); if (mx < 200) ink++; if (mx - mn > 40) { if (r === mx) red++; else if (b === mx) blue++; } }
  const k = f.replace(/-\d+\.jpg$/, "").slice(0, 12); (per[k] ??= []).push(`${(1000*red/ink|0)}/${(1000*blue/ink|0)}`); }
 for (const [k, v] of Object.entries(per)) console.log(k, v.join(" ")); })();
