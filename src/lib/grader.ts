import Anthropic from "@anthropic-ai/sdk";
import { percentageToGrade } from "@/lib/grading";
import { markTraceFailed, runLlm } from "@/lib/llmRun";
import type { ExamType, AIConfig, RoutingResult } from "@/lib/router";

// examType/modelo/temperature ya no se deciden acá — los decide el Agente
// Router (src/lib/router.ts) antes de llamar a gradeSubmission(). Se
// re-exportan estos símbolos para no romper a nadie que ya los importaba
// desde "@/lib/grader".
export type { ExamType, AIConfig } from "@/lib/router";
export { detectExamType } from "@/lib/router";

// Tipos de imagen que acepta el bloque "image" de la API de mensajes de
// Anthropic. Si algún día se sube otro formato, agregarlo acá y en
// EXT_TO_IMAGE_MEDIA_TYPE (src/lib/studentImage.ts) — deben mantenerse en sync.
export type StudentImageMediaType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

// 28-ago-2026: la respuesta del estudiante llega como imagen. 30-ago-2026: se
// agrega PDF — Claude lo acepta nativo como bloque "document" (procesa cada
// página como imagen internamente, funciona igual con PDFs escaneados sin
// texto embebido). Ambos casos evitan el OCR intermedio. Mismo tipo se usa
// para la pauta de corrección (ver PautaInput más abajo) — misma forma,
// puede ser imagen o PDF igual que el examen.
export type StudentInput =
    | { kind: "image"; mediaType: StudentImageMediaType; data: string }
    | { kind: "document"; data: string }; // PDF; media_type siempre "application/pdf"

// La pauta de corrección tiene exactamente la misma forma que la respuesta
// del estudiante (imagen o PDF) — se adjunta al mensaje igual que el examen.
export type PautaInput = StudentInput;

export interface GradingContext {
    assessmentTitle: string;
    assessmentDescription: string | null;
    courseName: string;
    // 30-ago-2026: corrección holística — se sacó la lista de criterios
    // (RubricItem[]) del contrato como fuente de la corrección. La IA ya no
    // recibe una lista de preguntas/criterios tipeada a mano para comparar:
    // lee la pauta de corrección adjunta directamente (mismo mecanismo que
    // el examen del estudiante, sin OCR) y devuelve un solo puntaje total +
    // feedback general. Ver docs/grading-conventions-skill/SKILL.md §3/§4/§10.
    maxTotalScore: number;
    studentInput: StudentInput;
    pautaInput: PautaInput;
    passingPercentage?: number;
    aiConfig?: AIConfig | null;
    // 26-sep-2026: para el registro de ejecuciones (EvaluationTrace, ver
    // src/lib/llmRun.ts) — permite registrar la llamada aunque falle antes de
    // que exista un Grading.
    assessmentId?: string;
    submissionId?: string;
    // 09-sep-2026: lista canónica de preguntas (código + puntaje máximo),
    // generada una sola vez al subir la pauta (ver src/lib/pautaStructure.ts
    // y rubric/extract/route.ts) y editable por el profesor. No cambia CÓMO
    // se corrige (sigue siendo un solo mensaje holístico, pauta+examen
    // adjuntos) — solo se usa para pedirle a la IA que además reporte un
    // desglose de puntaje por pregunta usando estos códigos exactos, para
    // poder armar la tabla de resultados por alumno/pregunta. Si viene
    // vacía o no viene, la corrección sigue funcionando igual, solo sin
    // desglose (compatibilidad con evaluaciones sin estructura extraída).
    criteria?: Array<{ id: string; name: string; maxScore: number }>;
}

export interface GradingResult {
    // 27-sep-2026: cuando la evaluación tiene preguntas definidas, totalScore
    // es la SUMA de los puntajes por pregunta, que es como la pauta define la
    // nota (cada pregunta con su puntaje, incluidos los parciales por paso).
    // Antes la nota salía del puntaje_total holístico que devolvía la IA, y no
    // siempre coincidía con su propio desglose (en una prueba real: total 6.5
    // vs. suma 4.5 → nota 3.7 vs. 2.9). Ver totalSource y holisticTotalScore.
    totalScore: number;
    maxScore: number;
    porcentaje: number;
    nota: number;
    generalFeedback: string;
    // Antes había un chainOfThought por criterio (CriterionResult[]) — ahora
    // es uno solo para toda la corrección, ya que el puntaje también es uno solo.
    chainOfThought: string;
    confidenceScore: number;
    examType: ExamType;
    modelUsed: string;
    promptTokens: number;
    completionTokens: number;
    executionTimeMs: number;
    // Texto exacto enviado a Claude en esta corrección — se persiste en
    // GradingVersion (ver schema.prisma) para que la consola de auditoría
    // pueda mostrar "el prompt que se usó para corregir" tal como fue, aunque
    // la config de la evaluación cambie después.
    systemPromptUsed: string;
    userPromptUsed: string;
    // 09-sep-2026: desglose de puntaje por pregunta, solo si ctx.criteria
    // venía con datos — mapeado por nombre exacto contra ctx.criteria. Vacío
    // si no había criteria o si la IA no devolvió el desglose.
    questionScores: Array<{ criteriaId: string; score: number; comment: string }>;
    // 27-sep-2026: de dónde salió totalScore. "suma_por_pregunta" cuando la IA
    // devolvió el puntaje de TODAS las preguntas de ctx.criteria; si falta
    // alguna (o no hay criteria), se usa el total holístico ("total_ia").
    totalSource: "suma_por_pregunta" | "total_ia";
    // El puntaje_total que declaró la IA, guardado aparte para poder medir
    // cuánto difiere de la suma por pregunta.
    holisticTotalScore: number;
    // 26-sep-2026: registro de la llamada en EvaluationTrace, para enlazarlo
    // con el Grading y la GradingVersion que se crean después.
    traceId: string | null;
}

const MATH_MODE_GUIDANCE = `MODO: Evaluación matemática/científica
- Verifica paso a paso los procedimientos matemáticos
- El proceso importa tanto como el resultado final: asigna puntaje parcial cuando el método es correcto aunque el resultado final sea erróneo
- Identifica errores aritméticos vs errores conceptuales (los conceptuales penalizan más)
- Valora la notación correcta, la organización lógica y la justificación de cada paso
- Para cálculo diferencial/integral: verifica reglas de derivación/integración, condiciones de contorno, simplificación
- Para ecuaciones diferenciales: verifica el método de solución, condiciones iniciales, verificación de la solución
- Sé riguroso y preciso en tu análisis`;

const HUMANITIES_MODE_GUIDANCE = `MODO: Evaluación de humanidades/ciencias sociales
- Evalúa la profundidad conceptual y la comprensión de ideas centrales
- Valora la calidad argumentativa: tesis clara, argumentos coherentes, evidencias pertinentes
- Considera el uso apropiado de vocabulario especializado y autores/teorías relevantes
- Para filosofía: evalúa rigor lógico, comprensión de corrientes filosóficas, capacidad de análisis crítico
- Para historia/antropología: evalúa contextualización, manejo de fuentes, análisis multicausal
- Aprecia la originalidad del pensamiento y la capacidad de síntesis
- El estilo y la coherencia del discurso también son criterios relevantes`;

const GENERAL_MODE_GUIDANCE = `MODO: Evaluación general
- Evalúa tanto el contenido como la forma de presentar las respuestas
- Valora la comprensión de conceptos clave, la claridad y la organización
- Asigna puntaje parcial cuando hay comprensión parcial
- Da retroalimentación específica y constructiva`;

// 21-sep-2026: `mixed` viene del Router (RoutingResult.mixed, ver router.ts)
// cuando clasificó las preguntas de la pauta pregunta por pregunta y
// encontró una mezcla real de math + humanities (no solo 1-2 preguntas
// sueltas de vocabulario ambiguo). En ese caso se combinan ambas guías en
// el mismo system prompt — sigue siendo UNA sola llamada a la API (la
// corrección sigue siendo holística, ver nota de alcance en router.ts), la
// IA aplica cada guía a la pregunta que corresponda dentro de esa misma
// pasada, guiándose por el enunciado real de cada pregunta en la pauta
// adjunta.
function buildSystemPrompt(examType: ExamType, mixed: boolean): string {
    const shared = `Eres un corrector de pruebas universitarias experto. Usas el sistema de evaluación chileno: notas de 1.0 a 7.0, donde 4.0 es la nota mínima de aprobación (el % exacto de aprobación para llegar a 4.0 te lo indican las instrucciones de abajo). Tu tarea es evaluar la respuesta de un estudiante comparándola contra la pauta de corrección adjunta a este mensaje. Debes ser justo, preciso y dar retroalimentación constructiva en español.`;

    if (mixed) {
        return `${shared}

Esta prueba mezcla preguntas de distinto tipo. Aplica la guía que corresponda a cada pregunta según su propio enunciado (no apliques una sola guía a toda la prueba):

${MATH_MODE_GUIDANCE}

${HUMANITIES_MODE_GUIDANCE}`;
    }

    if (examType === "math") return `${shared}\n\n${MATH_MODE_GUIDANCE}`;
    if (examType === "humanities") return `${shared}\n\n${HUMANITIES_MODE_GUIDANCE}`;
    return `${shared}\n\n${GENERAL_MODE_GUIDANCE}`;
}

function buildUserPrompt(ctx: GradingContext, examType: ExamType, mixed: boolean): string {
    const examTypeLabel = mixed
        ? "mixta (varias preguntas de distinto tipo — aplica la guía que corresponda a cada una según su enunciado)"
        : examType === "math"
            ? "matemática/científica"
            : examType === "humanities"
              ? "humanidades/ciencias sociales"
              : "general";

    // 09-sep-2026: si la evaluación tiene una lista canónica de preguntas
    // (ctx.criteria, ver GradingContext más arriba), se le pide a la IA que
    // además del total reporte un desglose por pregunta usando EXACTAMENTE
    // esos códigos — así el desglose de cada alumno usa las mismas columnas
    // y se puede armar la tabla de resultados. Si no hay criteria, se pide
    // solo el total, igual que antes del 09-sep-2026.
    const hasCriteria = !!ctx.criteria && ctx.criteria.length > 0;
    const criteriaListText = hasCriteria
        ? ctx.criteria!.map((c) => `- "${c.name}" (puntaje máximo: ${c.maxScore})`).join("\n")
        : "";

    const breakdownSection = hasCriteria
        ? `
=== PREGUNTAS DE LA PAUTA (lista fija, no la cambies) ===
Estas son las preguntas ya identificadas en la pauta, con su puntaje máximo. Úsalas tal cual para el desglose que pides el punto 5 de las instrucciones — no agregues, quites ni renombres preguntas:
${criteriaListText}
`
        : "";

    const breakdownInstruction = hasCriteria
        ? `
5. Da el puntaje que obtuvo el estudiante en CADA una de las preguntas listadas arriba, siguiendo la distribución de puntaje que indica la pauta para esa pregunta (incluidos los puntajes parciales por paso, p. ej. "0.5 ptos."), entre 0 y el máximo de la pregunta, más un comentario breve. La nota de la prueba se calcula como la suma de estos puntajes, tal como lo define la pauta — "puntaje_total" debe ser exactamente esa suma.`
        : "";

    const breakdownContract = hasCriteria
        ? `,
  "puntajes_por_pregunta": [
    { "nombre": "<código exacto de la pregunta, igual al de la lista de arriba>", "puntaje": <número entre 0 y el máximo de esa pregunta>, "comentario": "<feedback breve de esa pregunta>" }
  ]`
        : "";

    return `EVALUACIÓN: ${ctx.assessmentTitle}
CURSO: ${ctx.courseName}
TIPO DE PRUEBA: ${examTypeLabel}
DESCRIPCIÓN: ${ctx.assessmentDescription ?? "Sin descripción"}
PUNTAJE MÁXIMO TOTAL: ${ctx.maxTotalScore}

=== PAUTA DE CORRECCIÓN ===
La pauta de corrección (con las preguntas, las respuestas esperadas y el puntaje de cada una) viene adjunta a este mensaje como archivo, junto con la respuesta del estudiante. Revísala directamente ahí — no hay una lista de criterios aparte.
${breakdownSection}
=== RESPUESTA DEL ESTUDIANTE ===
La respuesta del estudiante también viene adjunta a este mensaje (imagen o PDF del examen, manuscrito u otro). Léela directamente desde el archivo adjunto — no hay transcripción de texto por separado.

=== INSTRUCCIONES ===
Evalúa la respuesta completa del estudiante comparándola contra la pauta adjunta:
1. Revisa cada pregunta de la pauta y compárala con lo que respondió el estudiante, pregunta por pregunta.
${hasCriteria
        ? `2. El puntaje total (entre 0 y ${ctx.maxTotalScore}, pueden ser decimales) es la suma de los puntajes por pregunta del punto 5, como lo define la pauta.`
        : `2. Da un solo puntaje total entre 0 y ${ctx.maxTotalScore} (pueden ser decimales) — internamente puedes sumar el puntaje de cada pregunta según la pauta, pero el resultado que entregas en "puntaje_total" es un único total.`}
3. Documenta tu razonamiento pregunta por pregunta en "razonamiento" (chain-of-thought).
4. Da retroalimentación general específica y constructiva para el estudiante.${breakdownInstruction}

Responde ÚNICAMENTE con un objeto JSON válido con esta estructura exacta:
{
  "puntaje_total": <número entre 0 y ${ctx.maxTotalScore}>,
  "razonamiento": "<análisis pregunta por pregunta, paso a paso, contra la pauta>",
  "retroalimentacion_general": "<comentario global sobre el desempeño del estudiante>",
  "confianza": <número entre 0 y 1 indicando tu confianza en la evaluación>${breakdownContract}
}`;
}

interface ClaudeGradingResponse {
    puntaje_total: number;
    razonamiento: string;
    retroalimentacion_general: string;
    confianza: number;
    // 09-sep-2026: solo viene cuando GradingContext.criteria no estaba vacío
    // (ver buildUserPrompt) — la IA reporta estos "nombre" usando los mismos
    // códigos que se le pasaron, se mapean de vuelta a criteriaId en
    // gradeSubmission() más abajo.
    puntajes_por_pregunta?: Array<{ nombre: string; puntaje: number; comentario?: string }>;
}

export const AVAILABLE_MODELS = [
    { id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6 (Recomendado)" },
    { id: "claude-opus-4-8", label: "Claude Opus 4.8 (Más capaz, más lento)" },
    { id: "claude-haiku-4-5-20251001", label: "Claude Haiku 4.5 (Rápido, económico)" },
] as const;

/**
 * Califica una entrega de forma holística. examType/modelo/temperature ya
 * vienen decididos por el Agente Router (routing) — este agente ya no los
 * recalcula, solo los usa. 30-ago-2026: se sacó el desglose por criterio —
 * la IA recibe la pauta completa adjunta (imagen o PDF, sin OCR, igual que
 * el examen del estudiante) y devuelve un solo puntaje total + feedback +
 * chain-of-thought. Contrato documentado en
 * docs/grading-conventions-skill/SKILL.md §3/§4/§10.
 */
export async function gradeSubmission(
    ctx: GradingContext,
    routing: RoutingResult,
): Promise<GradingResult> {
    const startTime = Date.now();
    const cfg = ctx.aiConfig;

    const { examType, selectedModel: model, temperature, mixed } = routing;
    const passingPercentage = cfg?.passingPct ?? ctx.passingPercentage ?? 60;

    // Use custom system prompt if set, otherwise use built-in strategy
    // (si el profesor fija un system prompt propio, tiene prioridad y se
    // ignora `mixed` — es su prompt, se asume que ya cubre lo que necesita).
    const systemPrompt = cfg?.systemPrompt?.trim() || buildSystemPrompt(examType, mixed);
    const userPrompt = buildUserPrompt(ctx, examType, mixed);

    // Append extra context to user prompt if configured
    const finalUserPrompt = cfg?.extraContext?.trim()
        ? `${userPrompt}\n\n=== INSTRUCCIONES ADICIONALES ===\n${cfg.extraContext.trim()}`
        : userPrompt;

    // Entrada multimodal: pauta y examen (imagen o PDF, sin OCR) van
    // primero (recomendado por Anthropic para mejor comprensión) y el texto
    // de instrucciones al final, en el mismo mensaje de usuario.
    // OJO: la anotación de tipo explícita acá es necesaria, no cosmética —
    // sin ella TS infiere estos bloques con los string literals ("image",
    // "base64", etc.) ensanchados a `string` (falta de contexto en un
    // ternario asignado a una const sin tipo), lo que rompe la validación
    // contra ContentBlockParam en messages.create() más abajo (verificado
    // con tsc --strict real, no solo el chequeo de sintaxis). Ver también
    // el bug de narrowing de isImageFile en page.tsx — misma familia de
    // problema (TS no infiere lo que "debería" sin ayuda explícita).
    // 09-sep-2026: cache_control ephemeral en el bloque de la pauta — el
    // mismo archivo se reenvía en cada corrección de la evaluación (una
    // pauta, muchos alumnos, sobre todo en "Calificar con IA" sobre todo el
    // lote, que llama a /grade una entrega tras otra). Con el breakpoint de
    // cache, Anthropic cobra a precio reducido (~10%) las veces que ese
    // mismo prefijo se reenvía dentro de la ventana de cache (por defecto
    // 5 min), sin cambiar qué lee el modelo ni la precisión — sigue siendo
    // el archivo completo, sin OCR. No sirve de nada cachear el examBlock
    // (cambia en cada llamada, un examen por alumno).
    const pautaBlock: Anthropic.ContentBlockParam =
        ctx.pautaInput.kind === "image"
            ? {
                  type: "image",
                  source: {
                      type: "base64",
                      media_type: ctx.pautaInput.mediaType,
                      data: ctx.pautaInput.data,
                  },
                  cache_control: { type: "ephemeral" },
              }
            : {
                  type: "document",
                  source: {
                      type: "base64",
                      media_type: "application/pdf",
                      data: ctx.pautaInput.data,
                  },
                  cache_control: { type: "ephemeral" },
              };

    const examBlock: Anthropic.ContentBlockParam =
        ctx.studentInput.kind === "image"
            ? {
                  type: "image",
                  source: {
                      type: "base64",
                      media_type: ctx.studentInput.mediaType,
                      data: ctx.studentInput.data,
                  },
              }
            : {
                  type: "document",
                  source: {
                      type: "base64",
                      media_type: "application/pdf",
                      data: ctx.studentInput.data,
                  },
              };

    // 26-sep-2026: la llamada pasa por runLlm(), que la deja registrada en
    // EvaluationTrace (también si falla).
    const run = await runLlm({
        agentRole: "Grader",
        model,
        temperature,
        maxTokens: cfg?.maxTokens ?? 4096,
        system: systemPrompt,
        userPrompt: finalUserPrompt,
        content: [pautaBlock, examBlock, { type: "text", text: finalUserPrompt }],
        assessmentId: ctx.assessmentId,
        submissionId: ctx.submissionId,
    });
    const rawText = run.text;

    // Extract JSON from the response (may be wrapped in markdown code block)
    const jsonMatch = rawText.match(/```json\s*([\s\S]*?)```/) ??
        rawText.match(/```\s*([\s\S]*?)```/) ?? [null, rawText];
    const jsonText = (jsonMatch[1] ?? rawText).trim();

    let parsed: ClaudeGradingResponse;
    try {
        parsed = JSON.parse(jsonText) as ClaudeGradingResponse;
    } catch {
        const message = `Claude returned invalid JSON: ${rawText.slice(0, 200)}`;
        await markTraceFailed(run.traceId, "json_invalido", message);
        throw new Error(message);
    }

    const maxScore = ctx.maxTotalScore;
    const holisticTotalScore = Math.max(0, Math.min(maxScore, Number(parsed.puntaje_total) || 0));

    // 09-sep-2026: mapea el desglose que devolvió la IA (por nombre) contra
    // ctx.criteria (la lista canónica que se le pasó en el prompt) para
    // obtener el criteriaId real. Si no venía ctx.criteria, o la IA no
    // devolvió puntajes_por_pregunta, o algún nombre no calza (no debería
    // pasar porque se le pidió que usara los códigos tal cual, pero un LLM
    // puede desviarse), esa pregunta simplemente no queda con desglose —
    // no bloquea la corrección, puntaje_total sigue siendo la fuente de la
    // nota.
    const normalize = (n: string) => n.trim().toLowerCase();
    const scoresByName = new Map(
        (parsed.puntajes_por_pregunta ?? []).map((p) => [normalize(p.nombre ?? ""), p]),
    );
    const questionScores = (ctx.criteria ?? []).flatMap((c) => {
        const match = scoresByName.get(normalize(c.name));
        if (!match) return [];
        return [{
            criteriaId: c.id,
            score: Math.max(0, Math.min(c.maxScore, Number(match.puntaje) || 0)),
            comment: match.comentario?.trim() ?? "",
        }];
    });

    // 27-sep-2026: la nota se calcula como lo define la pauta — suma de los
    // puntajes por pregunta. Solo si la IA puntuó TODAS las preguntas; si
    // falta alguna, sumar daría una nota artificialmente baja, así que se
    // usa el total holístico y queda registrado en totalSource.
    const hasAllQuestionScores = !!ctx.criteria && ctx.criteria.length > 0 && questionScores.length === ctx.criteria.length;
    const questionSum = Math.round(questionScores.reduce((sum, q) => sum + q.score, 0) * 100) / 100;
    const totalScore = hasAllQuestionScores ? Math.min(maxScore, questionSum) : holisticTotalScore;
    const totalSource: GradingResult["totalSource"] = hasAllQuestionScores ? "suma_por_pregunta" : "total_ia";
    const porcentaje = maxScore > 0 ? (totalScore / maxScore) * 100 : 0;
    const nota = percentageToGrade(porcentaje, passingPercentage);
    const executionTimeMs = Date.now() - startTime;

    return {
        totalScore,
        maxScore,
        porcentaje,
        nota,
        generalFeedback: parsed.retroalimentacion_general ?? "",
        chainOfThought: parsed.razonamiento ?? "",
        confidenceScore: Math.max(0, Math.min(1, parsed.confianza ?? 0.8)),
        examType,
        modelUsed: model,
        promptTokens: run.promptTokens,
        completionTokens: run.completionTokens,
        executionTimeMs,
        systemPromptUsed: systemPrompt,
        userPromptUsed: finalUserPrompt,
        questionScores,
        totalSource,
        holisticTotalScore,
        traceId: run.traceId,
    };
}
