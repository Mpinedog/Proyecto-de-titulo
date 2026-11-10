// 09-nov-2026: ¿cuántas correcciones que fallaron como «respuesta deforme» o «JSON
// inválido» se habrían leído con el arreglo de llmJson.ts (saltos de línea sin escapar)?
import { test } from "vitest";
import { prisma } from "@/lib/prisma";
import { parseLlmJson } from "@/lib/llmJson";
test("diag", async () => {
    const ts = await prisma.evaluationTrace.findMany({ where: { agentRole: "Grader", status: { in: ["sin_resultado", "json_invalido"] } }, orderBy: { createdAt: "asc" }, select: { createdAt: true, status: true, rawResponse: true } });
    const byDay: Record<string, { total: number; ahora: number }> = {};
    for (const t of ts) {
        const day = t.createdAt.toISOString().slice(0, 10);
        byDay[day] ??= { total: 0, ahora: 0 };
        byDay[day].total++;
        try {
            const p = parseLlmJson<{ puntajes_por_pregunta?: unknown[] }>(t.rawResponse ?? "");
            if (Array.isArray(p.puntajes_por_pregunta) && p.puntajes_por_pregunta.length > 0) byDay[day].ahora++;
        } catch { /* sigue fallando */ }
    }
    for (const [d, v] of Object.entries(byDay)) console.log(`fallas ${d}: ${v.total}, se leerían ahora: ${v.ahora}`);
    await prisma.$disconnect();
});
