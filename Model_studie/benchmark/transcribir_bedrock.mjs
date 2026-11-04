// Transcribe los 8 exámenes anonimizados con un modelo de Bedrock que lee
// imágenes (una llamada por página) y deja el texto en
// transcripciones-<nombre>/A#.txt, con el uso de tokens en uso.json.
// Mismo prompt que la transcripción hecha con Gemini (transcribe.tmp.test.ts).
//
//   node transcribir_bedrock.mjs <nombre> <modelId> [precioEntrada precioSalida]
import fs from "node:fs";
import path from "node:path";

const HERE = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, "$1");
const [NAME, MODEL, PRICE_IN = "0", PRICE_OUT = "0"] = process.argv.slice(2);
const env = fs.readFileSync("C:/Users/marti/Desktop/Computacion/SA/sa/.env", "utf8");
const KEY = /^BEDROCK_API_KEY=["']?([^"'\r\n#]+)/m.exec(env)[1].trim();
const REGION = "us-east-2";
const PAGES = path.join(HERE, "paginas");
const OUT = path.join(HERE, `transcripciones-${NAME}`);
fs.mkdirSync(OUT, { recursive: true });

const SYSTEM = `Eres un transcriptor de exámenes universitarios de matemáticas escritos a mano. Tu única tarea es copiar fielmente lo que escribió el alumno. No corriges, no completas, no resuelves y no opinas sobre si está bien o mal.`;
const PROMPT = `La imagen adjunta es UNA página del examen de un alumno (escaneada, escrita a mano). Transcríbela completa, en el orden en que aparece.

Reglas:
1. Copia exactamente lo que está escrito, incluidos los errores. No arregles signos, números ni operaciones aunque veas que están mal.
2. Identifica cada pregunta y parte con la etiqueta que usó el alumno (por ejemplo "P1 a) i)"). Si no la escribió, indica "[sin etiqueta]".
3. Escribe las matrices fila por fila, con una fila por línea y los elementos separados por espacios, dentro de corchetes. En las matrices aumentadas separa la parte derecha con "|". Usa fracciones como 3/2 y -1/2.
4. Copia las operaciones entre filas tal como aparecen (por ejemplo "F2 = F2 - 2F1").
5. Lo tachado se omite; anota "[tachado]" en su lugar. Si algo no se puede leer, escribe "[ilegible]". Si dudas entre dos lecturas, escribe la más probable seguida de "[dudoso]". No adivines.
6. Si el alumno encierra o destaca un resultado como respuesta final, márcalo con "RESULTADO FINAL:" antes de copiarlo.
7. No agregues comentarios, resúmenes ni evaluación. Solo la transcripción, en texto plano.`;

async function converse(imageB64) {
    const res = await fetch(`https://bedrock-runtime.${REGION}.amazonaws.com/model/${encodeURIComponent(MODEL)}/converse`, {
        method: "POST",
        headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
            system: [{ text: SYSTEM }],
            messages: [{ role: "user", content: [{ image: { format: "jpeg", source: { bytes: imageB64 } } }, { text: PROMPT }] }],
            inferenceConfig: { maxTokens: 4000, temperature: 0 },
        }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Bedrock ${res.status}: ${j.message ?? j.Message ?? "sin detalle"}`);
    return { text: (j.output?.message?.content ?? []).map((b) => b.text ?? "").join(""), usage: j.usage ?? {}, stop: j.stopReason };
}

const usageFile = path.join(OUT, "uso.json");
const usage = fs.existsSync(usageFile) ? JSON.parse(fs.readFileSync(usageFile, "utf8")) : { name: NAME, model: MODEL, exams: {} };
for (let i = 1; i <= 8; i++) {
    const code = `A${i}`;
    const file = path.join(OUT, `${code}.txt`);
    if (fs.existsSync(file)) continue;
    const pages = fs.readdirSync(PAGES).filter((f) => f.startsWith(`${code}_p`)).sort((a, b) => Number(a.match(/_p(\d+)/)[1]) - Number(b.match(/_p(\d+)/)[1]));
    let text = "", tin = 0, tout = 0, failed = null;
    const t0 = Date.now();
    for (const [n, p] of pages.entries()) {
        let r = null;
        for (let attempt = 1; attempt <= 3 && !r; attempt++) {
            try { r = await converse(fs.readFileSync(path.join(PAGES, p)).toString("base64")); }
            catch (e) {
                if (attempt === 3 || !/verified|429|503|Throttl|Too many|fetch failed|ECONNRESET|timeout/i.test(e.message)) { failed = e.message.slice(0, 200); break; }
                await new Promise((x) => setTimeout(x, 20000));
            }
        }
        if (!r) break;
        text += `=== Página ${n + 1} ===\n${r.text.trim()}\n\n`;
        tin += r.usage.inputTokens ?? 0; tout += r.usage.outputTokens ?? 0;
    }
    if (failed) { console.log(`${NAME} ${code}: ERROR ${failed}`); if (/verified|403|401|not support|Access/i.test(failed)) break; continue; }
    fs.writeFileSync(file, text);
    const cost = (tin * Number(PRICE_IN) + tout * Number(PRICE_OUT)) / 1e6;
    usage.exams[code] = { pages: pages.length, in: tin, out: tout, ms: Date.now() - t0, cost: Number(cost.toFixed(5)), chars: text.length };
    fs.writeFileSync(usageFile, JSON.stringify(usage, null, 2));
    console.log(`${NAME} ${code}: ${pages.length} págs, ${text.length} caracteres, entrada ${tin}, salida ${tout}, ${((Date.now() - t0) / 1000).toFixed(0)} s, US$${cost.toFixed(4)}`);
}
