// Script de medición (ver README.md de esta carpeta).
// Paso 1 de la corrección en dos pasos: transcribe cada examen (sin corregir)
// a un archivo de texto. Base LOCAL de Docker; el registro de ejecuciones
// queda ahí. Uso: TR_MODEL=gemini-3.5-flash [TR_CODES=A1,A8] [TR_BUDGET_USD=0.35]
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const LOCAL = "postgresql://postgres:postgres@localhost:5432/examai";
const HITO = process.env.BENCH_DIR!;
const MODEL = process.env.TR_MODEL ?? "gemini-3.5-flash";
const BUDGET = Number(process.env.TR_BUDGET_USD ?? 0.35);
const ONLY = (process.env.TR_CODES ?? "").split(",").map((s) => s.trim()).filter(Boolean);

const SYSTEM = `Eres un transcriptor de exámenes universitarios de matemáticas escritos a mano. Tu única tarea es copiar fielmente lo que escribió el alumno. No corriges, no completas, no resuelves y no opinas sobre si está bien o mal.`;

const PROMPT = `El examen del alumno viene adjunto (PDF escaneado, escrito a mano). Transcríbelo completo, en el orden en que aparece, página por página.

Reglas:
1. Copia exactamente lo que está escrito, incluidos los errores. No arregles signos, números ni operaciones aunque veas que están mal.
2. Identifica cada pregunta y parte con la etiqueta que usó el alumno (por ejemplo "P1 a) i)"). Si no la escribió, indica "[sin etiqueta]".
3. Escribe las matrices fila por fila, con una fila por línea y los elementos separados por espacios, dentro de corchetes. En las matrices aumentadas separa la parte derecha con "|". Usa fracciones como 3/2 y -1/2.
4. Copia las operaciones entre filas tal como aparecen (por ejemplo "F2 = F2 - 2F1").
5. Lo tachado se omite; anota "[tachado]" en su lugar. Si algo no se puede leer, escribe "[ilegible]". Si dudas entre dos lecturas, escribe la más probable seguida de "[dudoso]". No adivines.
6. Si el alumno encierra o destaca un resultado como respuesta final, márcalo con "RESULTADO FINAL:" antes de copiarlo.
7. No agregues comentarios, resúmenes ni evaluación. Solo la transcripción, en texto plano.

Empieza cada página con una línea "=== Página N ===".`;

it(`transcribir con ${MODEL}`, async () => {
    process.env.DATABASE_URL = LOCAL;
    process.env.DIRECT_URL = LOCAL;
    delete process.env.STAGE;
    const env = fs.readFileSync(".env", "utf8");
    for (const k of ["GEMINI_API_KEY", "STORAGE_DRIVER", "S3_BUCKET", "AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) {
        const m = new RegExp(`^${k}=["']?([^"'\\r\\n#]+)`, "m").exec(env);
        if (m) process.env[k] = m[1].trim();
    }
    const { prisma } = await import("@/lib/prisma");
    const { runLlm } = await import("@/lib/llmRun");
    const { loadStudentInput } = await import("@/lib/studentImage");
    const { estimateCostUsd } = await import("@/lib/models");
    const db = await prisma.$queryRaw<Array<{ db: string }>>`select current_database() as db`;
    expect(db[0].db).toBe("examai");

    const evalId: string = JSON.parse(fs.readFileSync(path.join(HITO, "flujo-gemini-3.5-flash.json"), "utf8")).evaluationId;
    const dir = path.join(HITO, "transcripciones");
    fs.mkdirSync(dir, { recursive: true });
    const subs = await prisma.submission.findMany({ where: { assessmentId: evalId }, include: { student: { select: { email: true } } } });
    let spent = 0;
    for (const s of subs.sort((a, b) => a.student.email.localeCompare(b.student.email))) {
        const m = /^alumno\.(a\d)@/.exec(s.student.email);
        if (!m || !s.fileUrl) continue;
        const code = m[1].toUpperCase();
        const file = path.join(dir, `${code}.txt`);
        if ((ONLY.length && !ONLY.includes(code)) || fs.existsSync(file)) continue;
        if (spent >= BUDGET) { console.log(`tope de US$${BUDGET}`); break; }
        const input = await loadStudentInput(s.fileUrl);
        const block = input.kind === "image"
            ? { type: "image" as const, source: { type: "base64" as const, media_type: input.mediaType, data: input.data } }
            : { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: input.data } };
        const t0 = Date.now();
        const run = await runLlm({
            agentRole: "Grader",
            model: MODEL,
            temperature: 0,
            maxTokens: 16000,
            system: SYSTEM,
            userPrompt: PROMPT,
            content: [block, { type: "text", text: PROMPT }],
            assessmentId: evalId,
            submissionId: s.id,
        });
        const cost = estimateCostUsd(run.modelUsed, { promptTokens: run.promptTokens, completionTokens: run.completionTokens, cacheCreationTokens: 0, cacheReadTokens: 0 }) ?? 0;
        spent += cost;
        fs.writeFileSync(file, run.text);
        console.log(`transcripción ${code}: ${run.text.length} caracteres, ${((Date.now() - t0) / 1000).toFixed(0)} s, entrada ${run.promptTokens}, salida ${run.completionTokens}, US$${cost.toFixed(4)} (acum. ${spent.toFixed(3)})`);
    }
    await prisma.$disconnect();
}, 60 * 60 * 1000);
