import { deflateSync } from "node:zlib";
import type Anthropic from "@anthropic-ai/sdk";
import { BEDROCK_PREFIX, estimateCostUsd } from "./models";
import { runLlm } from "./llmRun";

// 06-nov-2026: "Probar" de /admin/modelos. Hace hasta tres llamadas muy cortas
// a un modelo de Bedrock para comprobar el acceso y lo que se declaró en su
// ficha: texto, una imagen (si acepta imágenes) y un PDF con texto (si acepta
// PDF). Cada llamada queda en el registro de ejecuciones como "Laboratorio".
// Cuesta del orden de centésimas de centavo: unas pocas decenas de tokens.

export interface ProbeStep {
    name: "texto" | "imagen" | "pdf";
    ok: boolean;
    detail: string;
    answer: string | null;
    ms: number;
    promptTokens: number;
    completionTokens: number;
    costUsd: number | null;
}

// ── Muestras construidas en memoria (sin archivos) ───────────────────────────

function crc32(buf: Buffer): number {
    let c = ~0;
    for (const byte of buf) {
        c ^= byte;
        for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return ~c >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
}

/** PNG de 64×64 de un solo color (rojo). */
export function samplePng(): string {
    const size = 64;
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(size, 0);
    ihdr.writeUInt32BE(size, 4);
    ihdr[8] = 8; // bits por canal
    ihdr[9] = 2; // RGB
    const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => [220, 30, 30]).flat())]);
    const raw = Buffer.concat(Array.from({ length: size }, () => row));
    const png = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk("IHDR", ihdr),
        pngChunk("IDAT", deflateSync(raw)),
        pngChunk("IEND", Buffer.alloc(0)),
    ]);
    return png.toString("base64");
}

/** PDF de una página con el texto "Codigo de prueba: 4271". */
export function samplePdf(): string {
    const stream = "BT /F1 24 Tf 72 700 Td (Codigo de prueba: 4271) Tj ET";
    const objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ];
    let out = "%PDF-1.4\n";
    const offsets: number[] = [];
    objects.forEach((o, i) => {
        offsets.push(out.length);
        out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
    out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, "latin1").toString("base64");
}

// ── Prueba ───────────────────────────────────────────────────────────────────

async function step(
    name: ProbeStep["name"],
    modelId: string,
    content: Anthropic.ContentBlockParam[],
    check: (answer: string) => boolean,
    expected: string,
    professorId: string,
): Promise<ProbeStep> {
    const start = Date.now();
    try {
        const r = await runLlm({
            agentRole: "Laboratorio",
            model: modelId,
            temperature: 0,
            maxTokens: 300,
            system: "Eres un asistente de prueba. Responde en una sola línea, sin explicaciones.",
            userPrompt: `Prueba de conexión (${name})`,
            content,
            professorId,
        });
        const answer = r.text.trim().slice(0, 300);
        const ok = check(answer);
        return {
            name, ok, answer, ms: Date.now() - start, promptTokens: r.promptTokens, completionTokens: r.completionTokens,
            costUsd: estimateCostUsd(r.modelUsed, r),
            detail: ok ? "Respondió lo esperado." : `Respondió, pero no lo esperado (${expected}).`,
        };
    } catch (e) {
        return { name, ok: false, answer: null, ms: Date.now() - start, promptTokens: 0, completionTokens: 0, costUsd: null, detail: e instanceof Error ? e.message : String(e) };
    }
}

export async function probeBedrockModel(
    row: { key: string; supportsImages: boolean; documentMode: string },
    professorId: string,
): Promise<ProbeStep[]> {
    const modelId = `${BEDROCK_PREFIX}${row.key}`;
    const steps: ProbeStep[] = [];
    const text = await step("texto", modelId, [{ type: "text", text: "Responde exactamente con la palabra OK." }], (a) => /\bok\b/i.test(a), "OK", professorId);
    steps.push(text);
    // Si falla el texto (acceso, id, región, clave), las demás fallarían igual.
    if (!text.ok && text.answer === null) return steps;
    if (row.supportsImages) {
        steps.push(await step("imagen", modelId, [
            { type: "image", source: { type: "base64", media_type: "image/png", data: samplePng() } },
            { type: "text", text: "¿De qué color es esta imagen? Responde con una sola palabra en español." },
        ], (a) => /roj|red/i.test(a), "rojo", professorId));
    }
    if (row.documentMode !== "no") {
        steps.push(await step("pdf", modelId, [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: samplePdf() } },
            { type: "text", text: "¿Qué número aparece en el documento adjunto? Responde solo el número." },
        ], (a) => a.includes("4271"), "4271", professorId));
    }
    return steps;
}
