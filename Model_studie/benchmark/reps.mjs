// Repeticiones del benchmark: vuelve a corregir cada prueba de la evaluación
// del modelo (creada con flujo.mjs) hasta tener N corridas, y guarda el
// puntaje por subpregunta de cada corrida en bench-<modelo>.json.
// La corrida 1 es la corrección que ya está en la app.
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.EXAMAI_BASE ?? "http://localhost:3100"; // 3100 = servidor contra la base local
const MODEL = process.argv[2];
const RUNS = Number(process.argv[3] ?? 3);
const HERE = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, "$1");
const flow = JSON.parse(fs.readFileSync(path.join(HERE, `flujo-${MODEL}.json`), "utf8"));
const EVAL = flow.evaluationId;
const OUT = path.join(HERE, `bench-${MODEL}.json`);
const state = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : { model: MODEL, evaluationId: EVAL, runs: {} };
const save = () => fs.writeFileSync(OUT, JSON.stringify(state, null, 2));

async function scores() {
    const res = await fetch(`${BASE}/api/records?assessmentId=${EVAL}`);
    const body = await res.json();
    const out = {};
    for (const s of body.submissions) {
        const m = /^alumno\.(a\d)@/.exec(s.student.email);
        if (!m || !s.grading?.gradingDetails?.length) continue;
        out[m[1].toUpperCase()] = Object.fromEntries(s.grading.gradingDetails.map((d) => [d.rubricCriteria.name, Number(d.aiScore)]));
    }
    return out;
}

if (!state.runs["1"]) { state.runs["1"] = await scores(); save(); }
for (let r = 2; r <= RUNS; r++) {
    state.runs[r] ??= {};
    for (const [code, v] of Object.entries(flow.results)) {
        if (state.runs[r][code] || !v.submissionId) continue;
        for (let attempt = 1; attempt <= 5; attempt++) {
            const t0 = Date.now();
            const res = await fetch(`${BASE}/api/evaluations/${EVAL}/grade`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ submissionId: v.submissionId }) });
            const body = await res.json().catch(() => ({}));
            console.log(`corrida ${r} ${code}: HTTP ${res.status} en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
            if (res.ok && body.success !== false) {
                state.runs[r][code] = (await scores())[code];
                await new Promise((x) => setTimeout(x, 8000));
                save();
                break;
            }
            const msg = JSON.stringify(body);
            if (attempt === 4 || /quota|credit|billing/i.test(msg) || !/503|UNAVAILABLE|overloaded|529|per min/i.test(msg)) { console.log(`  ERROR ${msg.slice(0, 160)}`); break; }
            await new Promise((x) => setTimeout(x, 45000));
        }
    }
}
console.log("listo", MODEL, Object.fromEntries(Object.entries(state.runs).map(([r, v]) => [r, Object.keys(v).length])));
