// 09-nov-2026: muestra dónde sigue fallando la lectura de las respuestas del Grader que no se leen.
import { test } from "vitest";
import { prisma } from "@/lib/prisma";
import { escapeControlCharsInStrings, escapeStrayQuotes, extractJsonText, parseLlmJson, repairInvalidEscapes } from "@/lib/llmJson";
test("diag2", async () => {
    const ts = await prisma.evaluationTrace.findMany({ where: { agentRole: "Grader", status: { in: ["sin_resultado", "json_invalido"] }, createdAt: { gte: new Date("2026-11-09T00:00:00Z") } }, orderBy: { createdAt: "asc" }, select: { createdAt: true, rawResponse: true } });
    for (const t of ts) {
        try { const p = parseLlmJson<{ puntajes_por_pregunta?: unknown[] }>(t.rawResponse!); if (p.puntajes_por_pregunta?.length) continue; } catch { /* sigue */ }
        const s = escapeControlCharsInStrings(escapeStrayQuotes(repairInvalidEscapes(extractJsonText(t.rawResponse!))));
        try { JSON.parse(s); console.log(t.createdAt.toISOString(), "parsea pero sin puntajes"); } catch (e) { const pos = Number(((e as Error).message.match(/position (\d+)/) ?? [])[1]); console.log(t.createdAt.toISOString(), (e as Error).message.slice(0, 70)); console.log(JSON.stringify(s.slice(pos - 220, pos + 80))); }
    }
    await prisma.$disconnect();
});
