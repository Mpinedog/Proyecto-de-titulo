// Demostración del pipeline completo contra la app local (STAGE=dev: la API
// acepta la sesión de ADMIN sin cookie). Usa la pauta oficial y un examen
// anonimizado (encabezado tapado) asignado a una alumna ficticia.
import fs from "node:fs";
import path from "node:path";

const BASE = "http://localhost:3000";
const COURSE_ID = "6ba6e932-df85-4b9d-ae07-bbb50718a1e6"; // Álgebra Lineal
const STUDENT_ID = "48773299-a794-4a22-9b14-56f86b1d8b22"; // alumna ficticia
const PRUEBAS = "C:/Users/marti/Desktop/Computacion/SA/pruebas";
const PAUTA = path.join(PRUEBAS, "Pruebas algebra lineal", "prueba1_pauta (3).pdf");
const EXAMEN = path.join(PRUEBAS, "anonimizados", "examen_demo_anonimizado.pdf");
const OUT = path.join(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, "$1"), "demo-resultado.json");

async function call(label, url, init) {
    const t0 = Date.now();
    const res = await fetch(BASE + url, init);
    const body = await res.json().catch(() => ({}));
    const ms = Date.now() - t0;
    console.log(`${label}: HTTP ${res.status} en ${(ms / 1000).toFixed(1)} s`);
    if (!res.ok || body.success === false) throw new Error(`${label} falló: ${JSON.stringify(body).slice(0, 300)}`);
    return { body, ms };
}

function fileForm(fields, filePath) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    fd.append("file", new Blob([fs.readFileSync(filePath)], { type: "application/pdf" }), path.basename(filePath));
    return fd;
}

const result = { inicio: new Date().toISOString() };

const ev = await call("1. Crear evaluación", "/api/evaluations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
        courseId: COURSE_ID,
        title: "Demo Hito 1 — Prueba 1 (examen anonimizado)",
        description: "Demostración técnica del pipeline de calificación (Agente de pauta → Router → Grader).",
    }),
});
const evalId = ev.body.evaluation.id;
result.evaluationId = evalId;

const pauta = await call("2. Subir pauta (Agente de pauta)", `/api/evaluations/${evalId}/rubric/extract`, {
    method: "POST",
    body: fileForm({}, PAUTA),
});
const e = pauta.body.evaluation;
result.pauta = {
    ms: pauta.ms,
    asignatura: e.subjectCategory,
    origen: e.subjectCategorySource,
    justificacion: e.subjectCategoryReason,
    puntajeMaximo: Number(e.maxTotalScore),
    preguntas: e.rubricCriteria.map((c) => ({ nombre: c.name, max: Number(c.maxScore) })),
    advertencia: pauta.body.structureWarning,
};

const up = await call("3. Subir examen anonimizado", "/api/upload", {
    method: "POST",
    body: fileForm({ evaluationId: evalId }, EXAMEN),
});
const reg = await call("4. Registrar entrega", "/api/records/batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ assessmentId: evalId, records: [{ studentId: STUDENT_ID, fileName: up.body.url }] }),
});
const submissionId = reg.body.results?.[0]?.submissionId ?? reg.body.submissions?.[0]?.submissionId;
result.submissionId = submissionId;
result.registro = reg.body;

const grade = await call("5. Corregir (Router + Grader)", `/api/evaluations/${evalId}/grade`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ submissionId }),
});
result.correccion = { ms: grade.ms, ...grade.body };
result.fin = new Date().toISOString();
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ asignatura: result.pauta.asignatura, preguntas: result.pauta.preguntas.length, nota: grade.body.nota, puntaje: `${grade.body.puntajeObtenido}/${grade.body.puntajeMaximo}`, modelo: grade.body.modelLabel }, null, 1));
