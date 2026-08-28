import Anthropic from "@anthropic-ai/sdk";

// Agente de Ingesta de Pauta: lee el texto de una pauta de corrección (PDF con
// texto nativo, no escaneado) y la convierte en una lista estructurada de
// criterios de evaluación — la misma forma que ya usa RubricCriteria/RubricItem
// (ver src/lib/grader.ts) — para que el profesor la revise/edite antes de
// guardarla como la rúbrica vigente de la evaluación (flujo Human-in-the-Loop).
//
// No reemplaza el contrato de prompts/JSON del Grader (docs/grading-conventions-skill/
// SKILL.md) — es un paso previo y separado: arma la rúbrica, no califica nada.

export interface ExtractedCriterion {
    name: string;
    description: string | null;
    referenceAnswer: string | null;
    maxScore: number;
}

const DEFAULT_MODEL = "claude-sonnet-4-6";

function buildSystemPrompt(): string {
    return `Eres un asistente que lee pautas de corrección de pruebas universitarias y las convierte en una lista estructurada de criterios de evaluación, uno por cada pregunta o sub-pregunta independientemente calificable. Sé preciso y no inventes puntajes ni soluciones que no estén en el texto.`;
}

function buildUserPrompt(pautaText: string): string {
    return `=== PAUTA DE CORRECCIÓN ===
${pautaText}

=== INSTRUCCIONES ===
Convierte esta pauta en una lista de criterios de evaluación. Para cada pregunta o sub-pregunta que tenga su propio puntaje asignado en la pauta (por ejemplo P1.a.i, P1.a.ii, P2.b, etc.):
1. Usa la numeración/código exacto de la pauta como "nombre" del criterio (ej: "P1.a.i"). Si la pauta no numera así, usa un nombre breve que identifique la pregunta.
2. Si el enunciado de la pregunta aparece en la pauta, resúmelo en "descripcion". Si no aparece, deja null.
3. Copia la solución/respuesta completa tal como aparece en la pauta en "respuesta_referencia" — esta es la pauta que va a usar la IA para calificar, no la resumas ni la reinterpretes.
4. Usa el puntaje exacto asignado en la pauta para "puntaje_maximo" (número, puede ser decimal).
5. No agrupes sub-preguntas en un solo criterio si la pauta les asigna puntaje por separado — cada una es un criterio independiente.
6. No inventes criterios que no estén en la pauta.

Responde ÚNICAMENTE con un objeto JSON válido con esta estructura exacta:
{
  "criterios": [
    {
      "nombre": "<código o nombre corto de la pregunta>",
      "descripcion": "<enunciado breve, o null>",
      "respuesta_referencia": "<solución completa tal como aparece en la pauta>",
      "puntaje_maximo": <número>
    }
  ]
}`;
}

interface ClaudeExtractionResponse {
    criterios: Array<{
        nombre: string;
        descripcion: string | null;
        respuesta_referencia: string | null;
        puntaje_maximo: number;
    }>;
}

export async function extractRubricFromPautaText(pautaText: string): Promise<ExtractedCriterion[]> {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    const response = await client.messages.create({
        model: DEFAULT_MODEL,
        max_tokens: 4096,
        temperature: 0,
        system: buildSystemPrompt(),
        messages: [{ role: "user", content: buildUserPrompt(pautaText) }],
    });

    const rawText =
        response.content[0]?.type === "text" ? response.content[0].text : "";

    // Mismo fallback en cascada que usa grader.ts para extraer el bloque JSON.
    const jsonMatch = rawText.match(/```json\s*([\s\S]*?)```/) ??
        rawText.match(/```\s*([\s\S]*?)```/) ?? [null, rawText];
    const jsonText = (jsonMatch[1] ?? rawText).trim();

    let parsed: ClaudeExtractionResponse;
    try {
        parsed = JSON.parse(jsonText) as ClaudeExtractionResponse;
    } catch {
        throw new Error(`No se pudo interpretar la respuesta de la IA al leer la pauta: ${rawText.slice(0, 200)}`);
    }

    if (!Array.isArray(parsed.criterios) || parsed.criterios.length === 0) {
        throw new Error("La IA no encontró criterios con puntaje en esta pauta.");
    }

    return parsed.criterios
        .filter((c) => c.nombre?.trim())
        .map((c) => ({
            name: c.nombre.trim(),
            description: c.descripcion?.trim() || null,
            referenceAnswer: c.respuesta_referencia?.trim() || null,
            maxScore: Math.max(0, Number(c.puntaje_maximo) || 0),
        }));
}
