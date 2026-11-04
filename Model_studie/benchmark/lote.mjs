// Corrige los exámenes anonimizados A1..A8 (menos A3, ya corregido en la demo)
// en la evaluación de la demo, cada uno asignado a un alumno ficticio.
import fs from "node:fs";
import path from "node:path";

const BASE = "http://localhost:3000";
const EVAL = "3c9dd387-d5dd-4963-b52a-e84e114ddf19";
const DIR = "C:/Users/marti/Desktop/Computacion/SA/pruebas/anonimizados";
const HERE = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, "$1");
const OUT = path.join(HERE, "lote-resultado.json");

const STUDENTS = {
    A1: "62930a65-aeac-465c-a4d6-77a2f1b94913",
    A2: "5c282977-e0a0-4f70-bdf5-6be197647887",
    A4: "5cea9e74-b078-47cf-9310-3a9cee05fcaa",
    A5: "4abc2c1a-b03e-4ff5-92a1-6b081a286b5a",
    A6: "3deafd5c-c933-4877-a77b-81dd6b90baaf",
    A7: "19cee893-cf95-48c1-8062-a91fd61462e2",
    A8: "c37f9ed3-40d3-492c-8786-053fc360891e",
};

async function call(label, url, init) {
    const t0 = Date.now();
    const res = await fetch(BASE + url, init);
    const body = await res.json().catch(() => ({}));
    const ms = Date.now() - t0;
    console.log(`${label}: HTTP ${res.status} en ${(ms / 1000).toFixed(1)} s`);
    if (!res.ok || body.success === false) throw new Error(`${label} falló: ${JSON.stringify(body).slice(0, 300)}`);
    return { body, ms };
}

const results = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
for (const [code, studentId] of Object.entries(STUDENTS)) {
    if (results[code]?.correccion) continue; // ya corregido: no volver a gastar
    try {
        const file = path.join(DIR, `${code}.pdf`);
        const fd = new FormData();
        fd.append("evaluationId", EVAL);
        fd.append("file", new Blob([fs.readFileSync(file)], { type: "application/pdf" }), `${code}.pdf`);
        const up = await call(`${code} subir`, "/api/upload", { method: "POST", body: fd });
        const reg = await call(`${code} registrar`, "/api/records/batch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ assessmentId: EVAL, records: [{ studentId, fileName: up.body.url }] }),
        });
        const submissionId = reg.body.results?.[0]?.submissionId ?? reg.body.submissions?.[0]?.submissionId;
        const grade = await call(`${code} corregir`, `/api/evaluations/${EVAL}/grade`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ submissionId }),
        });
        results[code] = { submissionId, correccion: { ms: grade.ms, ...grade.body } };
    } catch (e) {
        console.log(`${code} ERROR: ${e.message}`);
        results[code] = { error: e.message };
    }
    fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
}
console.log("listo");
