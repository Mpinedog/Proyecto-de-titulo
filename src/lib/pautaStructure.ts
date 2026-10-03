import Anthropic from "@anthropic-ai/sdk";
import type { PautaInput } from "@/lib/grader";
import { markTraceFailed, runLlm } from "@/lib/llmRun";
import { DEFAULT_MAX_TOKENS, PAUTA_MODEL } from "@/lib/models";

// Estructura de la pauta (09-sep-2026): a diferencia del extractor viejo
// (pautaExtractor.ts, eliminado — trabajaba sobre texto ya extraído con
// pdf-parse, solo servía para pautas con texto nativo), esta versión lee la
// pauta directamente como archivo adjunto (imagen o PDF, escaneado o no —
// mismo mecanismo sin OCR que usa grader.ts) y le pide a Claude la lista de
// preguntas con su puntaje máximo. Se ejecuta UNA vez por pauta subida (no
// por cada corrección) para fijar una lista canónica de "código de pregunta
// → puntaje máximo" que grader.ts reutiliza en cada corrección para pedir
// el desglose por pregunta (ver GradingContext.criteria en grader.ts) — así
// las columnas de la tabla de resultados son las mismas para todos los
// alumnos, independiente de cómo cada corrección individual redacte su
// razonamiento. El profesor puede revisar/editar esta lista después en la
// pestaña "Rúbrica" (mismo endpoint PUT /rubric que ya existía).

export interface ExtractedCriterion {
    name: string;
    description: string | null;
    referenceAnswer: string | null;
    maxScore: number;
}

// 27-sep-2026: el Agente de pauta también clasifica la asignatura de la
// evaluación, en la misma llamada (costo casi nulo), entre las de la tabla de
// ruteo. Con eso el Router elige el agente corrector.
export interface SubjectOption {
    subject: string;
    label: string;
}

// 27-sep-2026: datos de la evaluación que ayudan a clasificar la asignatura
// (antes el agente solo veía la pauta). Si el título o el curso nombran el
// ramo es una señal fuerte; si son genéricos ("Prueba 1"), manda el contenido.
export interface PautaContext {
    title: string;
    courseName: string;
    description: string | null;
}

export interface PautaStructure {
    criteria: ExtractedCriterion[];
    subject: string | null;
    subjectReason: string | null;
}

function buildSystemPrompt(): string {
    return `Eres un asistente que lee pautas de corrección de pruebas universitarias (adjuntas como imagen o PDF, a veces escaneadas a mano) y las convierte en una lista estructurada de preguntas evaluables. Sé preciso: no inventes puntajes ni preguntas que no estén en el documento adjunto.`;
}

function buildUserPrompt(subjects: SubjectOption[], context: PautaContext): string {
    const subjectList = subjects.map((s) => `- "${s.subject}": ${s.label}`).join("\n");
    return `La pauta de corrección viene adjunta a este mensaje (imagen o PDF). Léela directamente desde el archivo adjunto.

=== DATOS DE LA EVALUACIÓN ===
Curso: ${context.courseName}
Evaluación: ${context.title}
Descripción: ${context.description?.trim() || "Sin descripción"}

=== INSTRUCCIONES ===
Convierte esta pauta en una lista de preguntas evaluables. Para cada pregunta o sub-pregunta que tenga su propio puntaje asignado en la pauta (por ejemplo P1.a.i, P1.a.ii, P2.b, etc.):
1. Usa la numeración/código exacto de la pauta como "nombre" (ej: "P1.a.i"). Si la pauta no numera así, usa un nombre breve y estable que identifique la pregunta (ej: "Pregunta 1").
2. Si el enunciado de la pregunta aparece en la pauta, resúmelo en "descripcion". Si no aparece, deja null.
3. Copia la solución/respuesta completa tal como aparece en la pauta en "respuesta_referencia". Si no aparece una solución explícita, deja null.
4. Usa el puntaje exacto asignado en la pauta para "puntaje_maximo" (número, puede ser decimal).
5. No agrupes sub-preguntas en una sola si la pauta les asigna puntaje por separado — cada una es una entrada independiente.
6. No inventes preguntas que no estén en la pauta.
7. Clasifica la asignatura de la prueba en UNA de estas claves. Usa como pista el nombre del curso, el título y la descripción de la evaluación: si nombran el ramo (p. ej. "Álgebra Lineal", "Cálculo I"), esa es una señal fuerte. Confírmalo con el contenido de las preguntas; si el curso o el título son genéricos (p. ej. "Prueba 1") o no calzan con las preguntas, decide por el contenido. Si ninguna clave calza, usa "general":
${subjectList}

Responde ÚNICAMENTE con un objeto JSON válido con esta estructura exacta:
{
  "asignatura": "<una de las claves de la lista>",
  "justificacion_asignatura": "<una frase: qué indica esa asignatura (curso, título y/o contenido de la pauta)>",
  "criterios": [
    {
      "nombre": "<código o nombre corto de la pregunta>",
      "descripcion": "<enunciado breve, o null>",
      "respuesta_referencia": "<solución completa tal como aparece en la pauta, o null>",
      "puntaje_maximo": <número>
    }
  ]
}`;
}

interface ClaudeExtractionResponse {
    asignatura?: string;
    justificacion_asignatura?: string;
    criterios: Array<{
        nombre: string;
        descripcion: string | null;
        respuesta_referencia: string | null;
        puntaje_maximo: number;
    }>;
}

/**
 * Lee la pauta adjunta (imagen o PDF, con o sin texto embebido) y devuelve
 * la lista de preguntas/puntajes que propone la IA. Lanza un Error legible
 * si la pauta no trae preguntas identificables o la respuesta no es JSON
 * válido — quien llame a esta función decide si eso debe bloquear la subida
 * de la pauta o solo mostrarse como advertencia (la pauta igual sirve para
 * calificar aunque esta extracción falle, ver rubric/extract/route.ts).
 */
export async function extractRubricStructureFromPauta(
    pautaInput: PautaInput,
    assessmentId: string,
    subjects: SubjectOption[],
    context: PautaContext,
): Promise<PautaStructure> {
    const pautaBlock: Anthropic.ContentBlockParam =
        pautaInput.kind === "image"
            ? {
                  type: "image",
                  source: { type: "base64", media_type: pautaInput.mediaType, data: pautaInput.data },
              }
            : {
                  type: "document",
                  source: { type: "base64", media_type: "application/pdf", data: pautaInput.data },
              };

    // 26-sep-2026: la llamada queda registrada en EvaluationTrace como
    // agente "Pauta" (antes no dejaba ningún rastro).
    const userPrompt = buildUserPrompt(subjects, context);
    const run = await runLlm({
        agentRole: "Pauta",
        model: PAUTA_MODEL,
        temperature: 0,
        // 27-sep-2026: antes 4096; una pauta larga (solución completa de cada
        // sub-pregunta) podía cortarse. Solo se cobran los tokens generados.
        maxTokens: DEFAULT_MAX_TOKENS,
        system: buildSystemPrompt(),
        userPrompt,
        content: [pautaBlock, { type: "text", text: userPrompt }],
        assessmentId,
    });
    const rawText = run.text;

    // Mismo fallback en cascada que usa grader.ts para extraer el bloque JSON.
    const jsonMatch = rawText.match(/```json\s*([\s\S]*?)```/) ??
        rawText.match(/```\s*([\s\S]*?)```/) ?? [null, rawText];
    const jsonText = (jsonMatch[1] ?? rawText).trim();

    let parsed: ClaudeExtractionResponse;
    try {
        parsed = JSON.parse(jsonText) as ClaudeExtractionResponse;
    } catch {
        const message = `No se pudo interpretar la respuesta de la IA al leer la pauta: ${rawText.slice(0, 200)}`;
        await markTraceFailed(run.traceId, "json_invalido", message);
        throw new Error(message);
    }

    if (!Array.isArray(parsed.criterios) || parsed.criterios.length === 0) {
        const message = "La IA no encontró preguntas con puntaje en esta pauta.";
        await markTraceFailed(run.traceId, "sin_resultado", message);
        throw new Error(message);
    }

    const criteria = parsed.criterios
        .filter((c) => c.nombre?.trim())
        .map((c) => ({
            name: c.nombre.trim(),
            description: c.descripcion?.trim() || null,
            referenceAnswer: c.respuesta_referencia?.trim() || null,
            maxScore: Math.max(0, Number(c.puntaje_maximo) || 0),
        }));
    // Solo se acepta una clave de la lista; cualquier otra cosa queda sin asignatura.
    const subject = subjects.some((s) => s.subject === parsed.asignatura) ? parsed.asignatura! : null;
    return { criteria, subject, subjectReason: subject ? parsed.justificacion_asignatura?.trim() || null : null };
}
