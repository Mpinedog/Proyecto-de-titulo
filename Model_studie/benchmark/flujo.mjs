// Flujo habitual completo con otro modelo: matricular alumnos (con código, sin
// datos reales), crear la evaluación, subir la pauta (Agente de pauta), fijar
// el modelo en Config IA, subir los 8 exámenes anonimizados y corregirlos.
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.EXAMAI_BASE ?? "http://localhost:3100"; // 3100 = servidor contra la base local
const COURSE_ID = "6ba6e932-df85-4b9d-ae07-bbb50718a1e6"; // Álgebra Lineal
const MODEL = process.argv[2] ?? "claude-sonnet-5";
const PRUEBAS = "C:/Users/marti/Desktop/Computacion/SA/pruebas";
const PAUTA = path.join(PRUEBAS, "Pruebas algebra lineal", "prueba1_pauta (3).pdf");
const HERE = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, "$1");
const OUT = path.join(HERE, `flujo-${MODEL}.json`);
const TITLE = "Prueba 1 — Álgebra Lineal 2026-10" + (MODEL === "claude-sonnet-5" ? "" : ` (${MODEL})`);

async function call(label, url, init) {
    const t0 = Date.now();
    const res = await fetch(BASE + url, init);
    const body = await res.json().catch(() => ({}));
    const ms = Date.now() - t0;
    console.log(`${label}: HTTP ${res.status} en ${(ms / 1000).toFixed(1)} s`);
    if (!res.ok || body.success === false) throw new Error(`${label} falló: ${JSON.stringify(body).slice(0, 400)}`);
    return { body, ms };
}
const json = (method, data) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
function fileForm(fields, filePath) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    fd.append("file", new Blob([fs.readFileSync(filePath)], { type: "application/pdf" }), path.basename(filePath));
    return fd;
}

const state = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : { model: MODEL, students: {}, results: {} };
const save = () => fs.writeFileSync(OUT, JSON.stringify(state, null, 2));

// 1. Alumnos (código en vez de nombre: no hay autorización para usar los reales)
for (let i = 1; i <= 8; i++) {
    const code = `A${i}`;
    if (state.students[code]) continue;
    try {
    await call(`matricular ${code}`, `/api/courses/${COURSE_ID}/enrollments`, json("POST", {
        nombre: `Alumno ${code}`, email: `alumno.${code.toLowerCase()}@alumnos-prueba.examai.test`,
    }));
    } catch (e) { console.log(`${code}: ya matriculado`); }
    state.students[code] = true; save();
}
const course = await call("leer curso", `/api/courses/${COURSE_ID}`);
const idByCode = {};
for (const e of course.body.course.enrollments) {
    const m = /^alumno\.(a\d)@/.exec(e.student.email);
    if (m) idByCode[m[1].toUpperCase()] = e.student.id;
}
if (Object.keys(idByCode).length !== 8) throw new Error("no encontré los 8 alumnos");

// 2. Evaluación + pauta + modelo
if (!state.evaluationId) {
    const ev = await call("crear evaluación", "/api/evaluations", json("POST", {
        courseId: COURSE_ID, title: TITLE,
        description: "Prueba 1 de Álgebra Lineal (matrices simétricas, inversas, factorización LU y sistemas con parámetros). Exámenes reales anonimizados.",
    }));
    state.evaluationId = ev.body.evaluation.id; save();
}
const EVAL = state.evaluationId;
if (!state.pauta) {
    const p = await call("subir pauta (Agente de pauta)", `/api/evaluations/${EVAL}/rubric/extract`, { method: "POST", body: fileForm({}, PAUTA) });
    const e = p.body.evaluation;
    state.pauta = { ms: p.ms, asignatura: e.subjectCategory, origen: e.subjectCategorySource, max: Number(e.maxTotalScore), preguntas: e.rubricCriteria.map((c) => `${c.name}=${Number(c.maxScore)}`) };
    save();
    console.log(JSON.stringify(state.pauta));
}
// Si el Agente de pauta no devolvió preguntas (p. ej. sin saldo en Anthropic),
// se copia la rúbrica ya extraída de la misma pauta en la evaluación de Sonnet 5.
if (!state.rubricOk) {
    const cur = await call("leer evaluación", `/api/evaluations/${EVAL}`);
    if (!cur.body.evaluation.rubricCriteria.length) {
        const src = await call("leer rúbrica de referencia", "/api/evaluations/e1378bae-f336-4080-b509-d3d6129769bc");
        const criterios = src.body.evaluation.rubricCriteria.map((c) => ({ name: c.name, description: c.description, maxScore: Number(c.maxScore), referenceAnswer: c.referenceAnswer }));
        await call("copiar rúbrica", `/api/evaluations/${EVAL}/rubric`, json("PUT", { criterios }));
        await call("fijar asignatura", `/api/evaluations/${EVAL}`, json("PUT", { title: TITLE, subjectCategory: "algebra_lineal" }));
        state.rubricCopied = true;
    }
    state.rubricOk = true; save();
}
if (!state.modelSet) {
    await call(`Config IA: modelo ${MODEL}`, `/api/evaluations/${EVAL}`, json("PUT", { title: TITLE, aiModel: MODEL }));
    state.modelSet = true; save();
}

// 3. Exámenes
for (let i = 1; i <= 8; i++) {
    const code = `A${i}`;
    if (state.results[code]?.correccion) continue;
    try {
        let sub = state.results[code]?.submissionId;
        if (!sub) {
            const up = await call(`${code} subir`, "/api/upload", { method: "POST", body: fileForm({ evaluationId: EVAL }, path.join(PRUEBAS, "anonimizados", `${code}.pdf`)) });
            const reg = await call(`${code} registrar`, "/api/records/batch", json("POST", { assessmentId: EVAL, records: [{ studentId: idByCode[code], fileName: up.body.url }] }));
            sub = reg.body.results?.[0]?.submissionId ?? reg.body.submissions?.[0]?.submissionId;
            state.results[code] = { submissionId: sub }; save();
        }
        let g;
        for (let attempt = 1; ; attempt++) {
            try { g = await call(`${code} corregir`, `/api/evaluations/${EVAL}/grade`, json("POST", { submissionId: sub })); break; }
            catch (e) {
                if (attempt >= 4 || /quota|credit|billing/i.test(e.message) || !/503|UNAVAILABLE|overloaded|529|per min/i.test(e.message)) throw e;
                await new Promise((r) => setTimeout(r, 45000));
            }
        }
        const { retroalimentacion, ...rest } = g.body;
        await new Promise((r) => setTimeout(r, 8000)); // ritmo: nivel gratuito de Gemini = 5 por minuto
        state.results[code].correccion = { ms: g.ms, ...rest };
    } catch (e) {
        console.log(`${code} ERROR: ${e.message}`);
        state.results[code] = { ...(state.results[code] ?? {}), error: e.message };
    }
    save();
}
console.log("listo", EVAL);
