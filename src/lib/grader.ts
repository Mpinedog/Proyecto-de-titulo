import Anthropic from "@anthropic-ai/sdk";
import { parseLlmJson } from "@/lib/llmJson";
import { DEFAULT_PASSING_PCT, percentageToGrade, rubricBonusTotal } from "@/lib/grading";
import { GRADING_TOOLS, runGradingTool } from "@/lib/gradingTools";
import { markTraceFailed, runLlm } from "@/lib/llmRun";
import type { RoutingDecision } from "@/lib/router";
import { RETRIED_TRACE_PREFIX } from "@/lib/gradingHealth";
import { DEFAULT_MAX_TOKENS, scannedExamError, type Effort, type ThinkingMode } from "@/lib/models";

// El modelo, el razonamiento, el esfuerzo, la temperatura y la guía de
// corrección los decide el Agente Router (src/lib/router.ts) según la
// asignatura; este agente solo los usa.

/** Configuración de la evaluación que el profesor puede ajustar (Config IA). */
export interface GradingOptions {
    systemPrompt?: string | null;
    // 06-nov-2026: plantilla propia de las instrucciones (variables en
    // GRADER_VARIABLES); null = GRADER_INSTRUCTIONS_TEMPLATE.
    instructionsTemplate?: string | null;
    extraContext?: string | null;
    passingPct?: number | null;
    maxTokens?: number | null;
}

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
    options?: GradingOptions | null;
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
    // 06-nov-2026: enunciado y respuesta de referencia, solo para la variable
    // {{preguntas_detalle}} (no van en la plantilla por defecto).
    criteria?: Array<{ id: string; name: string; maxScore: number; description?: string | null; referenceAnswer?: string | null; isBonus?: boolean }>;
    // 18-oct-2026: corrección en dos pasos. Si viene, el Grader corrige sobre
    // esta transcripción del examen (Agente de Ingesta, transcriber.ts) en vez
    // de leer el archivo; la pauta sigue adjunta como archivo.
    transcription?: string | null;
    // 06-nov-2026: corrección rápida, sin evaluación: a quién se atribuye el costo.
    professorId?: string | null;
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
    modelUsed: string;
    // 27-sep-2026: ruta del Router y lo que efectivamente se envió al modelo.
    subject: string;
    thinkingMode: ThinkingMode;
    effort: Effort | null;
    temperature: number | null;
    promptTokens: number;
    completionTokens: number;
    // 06-nov-2026: tokens de caché, para estimar el costo (estimateCostUsd).
    cacheCreationTokens: number;
    cacheReadTokens: number;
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
    // 18-oct-2026: transcripción sobre la que se corrigió (null = un paso).
    transcriptionUsed: string | null;
}

// 06-nov-2026: los prompts del Grader son plantillas con variables {{nombre}},
// para que la corrección rápida (/admin/correccion-rapida) pueda editarlos,
// guardarlos y mostrar el texto exacto que recibe el modelo. Las plantillas por
// defecto producen el mismo texto, carácter por carácter, que el prompt
// anterior al 06-nov (lo verifica grader.test.ts): producción no cambia.

// 27-sep-2026: la guía de corrección ya no se elige entre tres modos fijos
// (matemática/humanidades/general, por keywords): viene de la política de la
// asignatura en la tabla de ruteo (RoutingPolicy.guidance).
export const GRADER_SYSTEM_TEMPLATE = `Eres un corrector de pruebas universitarias experto. Usas el sistema de evaluación chileno: notas de 1.0 a 7.0, donde 4.0 es la nota mínima de aprobación (el % exacto de aprobación para llegar a 4.0 te lo indican las instrucciones de abajo). Tu tarea es evaluar la respuesta de un estudiante comparándola contra la pauta de corrección adjunta a este mensaje. Debes ser justo, preciso y dar retroalimentación constructiva en español.

{{guia_asignatura}}`;

// 18-oct-2026: instrucciones de las herramientas de cálculo (gradingTools.ts),
// las mismas del benchmark del 11-oct (dos pasos + herramientas).
const TOOLS_SECTION = `
=== HERRAMIENTAS DE CÁLCULO ===
Dispones de herramientas de cálculo exacto. Úsalas para comprobar hechos antes de puntuar:
- Antes de afirmar que un resultado numérico del alumno (una inversa, L, U, una matriz escalonada, un vector) es correcto o incorrecto, compáralo con el de la pauta usando comparar_matrices.
- Para comprobar una inversa o una factorización, usa verificar_producto.
- Si necesitas saber en qué paso del escalonamiento se equivocó el alumno, usa aplicar_operaciones_fila.
Las herramientas solo aceptan números: si una matriz tiene parámetros (a, k, p), razona esa parte sin ellas. Cuando termines de comprobar, responde únicamente con el JSON pedido.
`;

export const GRADER_INSTRUCTIONS_TEMPLATE = `EVALUACIÓN: {{titulo}}
CURSO: {{curso}}
ASIGNATURA: {{asignatura}}
DESCRIPCIÓN: {{descripcion}}
PUNTAJE MÁXIMO TOTAL: {{puntaje_maximo}}

=== PAUTA DE CORRECCIÓN ===
La pauta de corrección (con las preguntas, las respuestas esperadas y el puntaje de cada una) viene adjunta a este mensaje como archivo, junto con la respuesta del estudiante. Revísala directamente ahí — no hay una lista de criterios aparte.
{{lista_preguntas}}{{herramientas}}
=== RESPUESTA DEL ESTUDIANTE ===
{{como_llega_el_examen}}

=== INSTRUCCIONES ===
Evalúa la respuesta completa del estudiante comparándola contra la pauta adjunta:
1. Revisa cada pregunta de la pauta y compárala con lo que respondió el estudiante, pregunta por pregunta.
{{instruccion_total}}
3. Documenta tu razonamiento pregunta por pregunta en "razonamiento" (chain-of-thought).
4. Da retroalimentación general específica y constructiva para el estudiante.{{instruccion_desglose}}

{{formato_json}}`;

/** Último bloque del mensaje, después del examen (fijo). */
export const GRADER_CLOSING_TEXT = "Responde ahora únicamente con el objeto JSON pedido en las instrucciones.";
/** Encabezado del bloque con la transcripción, en dos pasos (fijo). */
export const TRANSCRIPTION_HEADER = "=== TRANSCRIPCIÓN DEL EXAMEN ===";

/** Variables que aceptan las plantillas del Grader, con qué contienen. */
export const GRADER_VARIABLES: Array<{ name: string; where: "system" | "instrucciones"; description: string }> = [
    { name: "guia_asignatura", where: "system", description: "La guía de corrección de la asignatura, de la tabla de ruteo (Router)." },
    { name: "titulo", where: "instrucciones", description: "Título de la evaluación (en la corrección rápida, el de la sesión)." },
    { name: "curso", where: "instrucciones", description: "Nombre del curso (en la corrección rápida, el nombre de la asignatura)." },
    { name: "asignatura", where: "instrucciones", description: "Asignatura que decidió el Router (Álgebra Lineal, Cálculo, …)." },
    { name: "descripcion", where: "instrucciones", description: "Descripción de la evaluación, o \"Sin descripción\"." },
    { name: "puntaje_maximo", where: "instrucciones", description: "Suma de los puntajes máximos de las preguntas (sin las bonus)." },
    { name: "lista_preguntas", where: "instrucciones", description: "La lista fija de preguntas con su puntaje máximo (solo códigos), para el desglose. Vacía si no hay preguntas." },
    { name: "preguntas_detalle", where: "instrucciones", description: "Lo mismo, pero con el enunciado y la respuesta de referencia que extrajo el Agente de pauta. No va en la plantilla por defecto (la pauta ya viene adjunta)." },
    { name: "herramientas", where: "instrucciones", description: "Instrucciones de las herramientas de cálculo; vacía si no se usan (requieren dos pasos y Gemini)." },
    { name: "como_llega_el_examen", where: "instrucciones", description: "Explica al modelo si el examen viene como archivo (un paso) o como transcripción (dos pasos), y qué significan [tachado], [ilegible] y [dudoso]." },
    { name: "instruccion_total", where: "instrucciones", description: "Punto 2 de las instrucciones: cómo calcular el puntaje total." },
    { name: "instruccion_desglose", where: "instrucciones", description: "Punto 5: pedir el puntaje de cada pregunta. Vacía si no hay preguntas." },
    { name: "formato_json", where: "instrucciones", description: "El formato JSON exacto de la respuesta. Imprescindible: sin él la app no puede leer la corrección." },
];

/** Variables sin las que la corrección no funciona bien. */
export const REQUIRED_INSTRUCTION_VARIABLES = ["formato_json", "como_llega_el_examen"] as const;

/** Reemplaza {{nombre}} por su valor; las variables desconocidas quedan tal cual. */
export function renderTemplate(template: string, vars: Record<string, string>): string {
    return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (whole, name: string) => (name in vars ? vars[name] : whole));
}

/** Lo que necesita armar el prompt (un subconjunto de GradingContext). */
export type GraderPromptInputs = Pick<GradingContext, "assessmentTitle" | "assessmentDescription" | "courseName" | "maxTotalScore" | "criteria" | "transcription">;

/** Valores de las variables de la plantilla de instrucciones. */
export function graderVariables(ctx: GraderPromptInputs, subjectLabel: string, withTools: boolean): Record<string, string> {
    // 09-sep-2026: si la evaluación tiene una lista canónica de preguntas
    // (ctx.criteria, ver GradingContext más arriba), se le pide a la IA que
    // además del total reporte un desglose por pregunta usando EXACTAMENTE
    // esos códigos — así el desglose de cada alumno usa las mismas columnas
    // y se puede armar la tabla de resultados. Si no hay criteria, se pide
    // solo el total, igual que antes del 09-sep-2026.
    const criteria = ctx.criteria ?? [];
    const hasCriteria = criteria.length > 0;
    // 26-nov-2026: preguntas de puntos extra (bonus): suman al total, que puede pasar del máximo.
    const bonusTotal = rubricBonusTotal(criteria);
    const scoreCeiling = Math.round((ctx.maxTotalScore + bonusTotal) * 100) / 100;
    const criterionLine = (c: (typeof criteria)[number]) =>
        `- "${c.name}" (puntaje máximo: ${c.maxScore}${c.isBonus ? `; BONUS: puntos extra que se suman al total, pero no forman parte de los ${ctx.maxTotalScore} puntos de la prueba` : ""})`;
    const criteriaListText = criteria.map(criterionLine).join("\n");

    const breakdownSection = hasCriteria
        ? `
=== PREGUNTAS DE LA PAUTA (lista fija, no la cambies) ===
Estas son las preguntas ya identificadas en la pauta, con su puntaje máximo. Úsalas tal cual para el desglose que pides el punto 5 de las instrucciones — no agregues, quites ni renombres preguntas:
${criteriaListText}
`
        : "";

    const detailSection = hasCriteria
        ? `
=== PREGUNTAS DE LA PAUTA (lista fija, no la cambies) ===
${criteria
    .map((c) => {
        const lines = [criterionLine(c)];
        if (c.description?.trim()) lines.push(`  Enunciado: ${c.description.trim()}`);
        if (c.referenceAnswer?.trim()) lines.push(`  Respuesta de referencia: ${c.referenceAnswer.trim()}`);
        return lines.join("\n");
    })
    .join("\n")}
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

    return {
        titulo: ctx.assessmentTitle,
        curso: ctx.courseName,
        asignatura: subjectLabel,
        descripcion: ctx.assessmentDescription ?? "Sin descripción",
        puntaje_maximo: String(ctx.maxTotalScore),
        lista_preguntas: breakdownSection,
        preguntas_detalle: detailSection,
        herramientas: withTools ? TOOLS_SECTION : "",
        como_llega_el_examen: ctx.transcription
            ? `La respuesta del estudiante NO viene como archivo: va en este mensaje, en la sección "TRANSCRIPCIÓN DEL EXAMEN", como una transcripción literal de lo que escribió a mano, hecha antes de esta corrección. Corrige sobre esa transcripción. "[tachado]" marca contenido que el alumno tachó, "[ilegible]" lo que no se pudo leer y "[dudoso]" una lectura incierta; "RESULTADO FINAL:" marca lo que el alumno destacó como respuesta. Si una parte que decide el puntaje está marcada "[ilegible]" o "[dudoso]", dilo en el comentario de esa pregunta y baja tu "confianza".`
            : `La respuesta del estudiante también viene adjunta a este mensaje (imagen o PDF del examen, manuscrito u otro). Léela directamente desde el archivo adjunto — no hay transcripción de texto por separado.`,
        instruccion_total: hasCriteria
            ? `2. El puntaje total (entre 0 y ${scoreCeiling}, pueden ser decimales) es la suma de los puntajes por pregunta del punto 5, como lo define la pauta${bonusTotal > 0 ? `, incluidos los puntos extra de las preguntas BONUS (por eso puede pasar de ${ctx.maxTotalScore})` : ""}.`
            : `2. Da un solo puntaje total entre 0 y ${ctx.maxTotalScore} (pueden ser decimales) — internamente puedes sumar el puntaje de cada pregunta según la pauta, pero el resultado que entregas en "puntaje_total" es un único total.`,
        instruccion_desglose: breakdownInstruction,
        formato_json: `Responde ÚNICAMENTE con un objeto JSON válido con esta estructura exacta:
{
  "puntaje_total": <número entre 0 y ${scoreCeiling}>,
  "razonamiento": "<análisis pregunta por pregunta, paso a paso, contra la pauta>",
  "retroalimentacion_general": "<comentario global sobre el desempeño del estudiante>",
  "confianza": <número entre 0 y 1 indicando tu confianza en la evaluación>${breakdownContract}
}`,
    };
}

/**
 * System prompt e instrucciones que recibe el Grader, ya con las variables
 * reemplazadas. Lo usa gradeSubmission y la vista previa de la corrección rápida.
 */
export function buildGraderPrompts(
    ctx: GraderPromptInputs,
    routing: Pick<RoutingDecision, "guidance" | "subjectLabel" | "tools">,
    cfg?: GradingOptions | null,
): { system: string; user: string; withTools: boolean } {
    // Si el profesor fija un system prompt propio, tiene prioridad sobre la
    // plantilla por defecto; igual puede usar {{guia_asignatura}}.
    const system = renderTemplate(cfg?.systemPrompt?.trim() || GRADER_SYSTEM_TEMPLATE, { guia_asignatura: routing.guidance });
    // Las herramientas necesitan los números como texto: solo con transcripción.
    const withTools = routing.tools && !!ctx.transcription;
    const userPrompt = renderTemplate(cfg?.instructionsTemplate?.trim() || GRADER_INSTRUCTIONS_TEMPLATE, graderVariables(ctx, routing.subjectLabel, withTools));
    const user = cfg?.extraContext?.trim() ? `${userPrompt}\n\n=== INSTRUCCIONES ADICIONALES ===\n${cfg.extraContext.trim()}` : userPrompt;
    return { system, user, withTools };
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

/** 04-dic-2026: intentos del Grader cuando la respuesta no sirve (ver gradeSubmission). */
export const GRADER_MAX_ATTEMPTS = 2;

/** Recordatorio que se agrega al final del mensaje en el segundo intento. */
export const GRADER_RETRY_NOTE =
    "IMPORTANTE: tu respuesta anterior no se pudo usar porque no traía el puntaje de cada pregunta. " +
    "Responde con el objeto JSON completo, con las cinco claves de las instrucciones " +
    "(puntaje_total, razonamiento, retroalimentacion_general, confianza y puntajes_por_pregunta), " +
    "y en puntajes_por_pregunta una entrada por cada pregunta de la lista, con el nombre exacto.";

export type GraderReading =
    | {
          ok: true;
          parsed: ClaudeGradingResponse;
          holisticTotalScore: number;
          questionScores: GradingResult["questionScores"];
      }
    | { ok: false; status: "json_invalido" | "sin_resultado"; message: string };

/**
 * Lee la respuesta del Grader (función pura, sin base ni IA). Falla si no es
 * JSON o si la pauta tiene preguntas y la IA no puntuó ninguna; el mensaje
 * dice cuál de las dos cosas pasó y va al registro y al profesor.
 */
export function readGraderResponse(
    rawText: string,
    criteria: NonNullable<GradingContext["criteria"]>,
    scoreCeiling: number,
): GraderReading {
    const excerpt = rawText.slice(0, 200);
    // 11-oct-2026: lectura tolerante en un solo lugar (llmJson.ts): acepta el
    // bloque ```json y repara el LaTeX con una sola barra invertida, que antes
    // hacía perder la corrección completa.
    let parsed: ClaudeGradingResponse;
    try {
        parsed = parseLlmJson<ClaudeGradingResponse>(rawText);
    } catch {
        return { ok: false, status: "json_invalido", message: `La IA devolvió una respuesta que no es JSON válido: ${excerpt}` };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, status: "json_invalido", message: `La IA no devolvió un objeto JSON: ${excerpt}` };
    }

    const holisticTotalScore = Math.max(0, Math.min(scoreCeiling, Number(parsed.puntaje_total) || 0));

    // 09-sep-2026: mapea el desglose que devolvió la IA (por nombre) contra
    // criteria (la lista canónica que se le pasó en el prompt) para obtener el
    // criteriaId real. Si algún nombre no calza (no debería pasar porque se le
    // pidió que usara los códigos tal cual, pero un LLM puede desviarse), esa
    // pregunta no queda con desglose y la nota sale del total holístico.
    const normalize = (n: string) => n.trim().toLowerCase();
    const reported = Array.isArray(parsed.puntajes_por_pregunta) ? parsed.puntajes_por_pregunta : [];
    const scoresByName = new Map(reported.map((p) => [normalize(String(p?.nombre ?? "")), p]));
    const questionScores = criteria.flatMap((c) => {
        const match = scoresByName.get(normalize(c.name));
        if (!match) return [];
        return [{
            criteriaId: c.id,
            score: Math.max(0, Math.min(c.maxScore, Number(match.puntaje) || 0)),
            comment: typeof match.comentario === "string" ? match.comentario.trim() : "",
        }];
    });

    // 06-nov-2026: si la pauta tiene preguntas y la IA no puntuó ninguna, la
    // respuesta no sirve (en el piloto, Gemini devolvió el JSON sin ninguna
    // letra "s" y la clave puntajes_por_pregunta no se reconoció). Antes se
    // guardaba el total global, que en ese caso era 0, y quedaba un 1,0 como si
    // fuera una corrección válida. Ahora falla y se puede volver a corregir.
    if (criteria.length > 0 && questionScores.length === 0) {
        const message = reported.length === 0
            ? `La IA respondió sin el puntaje de cada pregunta (faltó «puntajes_por_pregunta» en el JSON): ${excerpt}`
            : `Ninguna de las ${reported.length} preguntas que puntuó la IA calza con los nombres de la pauta: ${excerpt}`;
        return { ok: false, status: "sin_resultado", message };
    }
    return { ok: true, parsed, holisticTotalScore, questionScores };
}

/**
 * Califica una entrega de forma holística. El modelo, el razonamiento, el
 * esfuerzo, la temperatura y la guía vienen decididos por el Agente Router
 * (routing) según la asignatura — este agente solo los usa. 30-ago-2026: se sacó el desglose por criterio —
 * la IA recibe la pauta completa adjunta (imagen o PDF, sin OCR, igual que
 * el examen del estudiante) y devuelve un solo puntaje total + feedback +
 * chain-of-thought. Contrato documentado en
 * docs/grading-conventions-skill/SKILL.md §3/§4/§10.
 */
export async function gradeSubmission(
    ctx: GradingContext,
    routing: RoutingDecision,
): Promise<GradingResult> {
    const startTime = Date.now();
    const cfg = ctx.options;
    const model = routing.model;
    const passingPercentage = cfg?.passingPct ?? ctx.passingPercentage ?? DEFAULT_PASSING_PCT;

    // 06-nov-2026: un modelo de Bedrock que no ve el PDF corregiría un examen vacío.
    const scanError = ctx.transcription ? null : scannedExamError(model, ctx.studentInput.kind);
    if (scanError) throw new Error(scanError);
    const { system: systemPrompt, user: finalUserPrompt, withTools } = buildGraderPrompts(ctx, routing, cfg);

    // Entrada multimodal: pauta y examen (imagen o PDF, sin OCR) e instrucciones
    // van en el mismo mensaje de usuario.
    // OJO: la anotación de tipo explícita acá es necesaria, no cosmética —
    // sin ella TS infiere estos bloques con los string literals ("image",
    // "base64", etc.) ensanchados a `string` (falta de contexto en un
    // ternario asignado a una const sin tipo), lo que rompe la validación
    // contra ContentBlockParam en messages.create() más abajo (verificado
    // con tsc --strict real, no solo el chequeo de sintaxis). Ver también
    // el bug de narrowing de isImageFile en page.tsx — misma familia de
    // problema (TS no infiere lo que "debería" sin ayuda explícita).
    // 31-oct-2026: lo que se repite entre alumnos (sistema, pauta e instrucciones)
    // va primero y lo propio de cada examen al final. Los tres proveedores cachean
    // por prefijo, y en Gemini el prefijo con solo la pauta quedaba cerca del mínimo
    // de 4096 tokens. En Anthropic, el punto de caché es el fin de las instrucciones.
    const pautaBlock: Anthropic.ContentBlockParam =
        ctx.pautaInput.kind === "image"
            ? {
                  type: "image",
                  source: {
                      type: "base64",
                      media_type: ctx.pautaInput.mediaType,
                      data: ctx.pautaInput.data,
                  },
              }
            : {
                  type: "document",
                  source: {
                      type: "base64",
                      media_type: "application/pdf",
                      data: ctx.pautaInput.data,
                  },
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

    const instructionsBlock: Anthropic.ContentBlockParam = { type: "text", text: finalUserPrompt, cache_control: { type: "ephemeral" } };
    const closingBlock: Anthropic.ContentBlockParam = { type: "text", text: GRADER_CLOSING_TEXT };

    // 26-sep-2026: la llamada pasa por runLlm(), que la deja registrada en
    // EvaluationTrace (también si falla).
    // 04-dic-2026: si la respuesta no sirve (no es JSON o no trae el puntaje de
    // ninguna pregunta) se reintenta una vez. En el examen de Organización
    // Industrial Gemini devolvió un JSON válido con el total y el desglose solo
    // como texto en «razonamiento», sin «puntajes_por_pregunta», y el alumno
    // quedó sin nota en el lote. Cada intento es una fila del registro; el
    // fallido queda marcado como «Reintentada» para que el monitor no lo cuente
    // como falla si el segundo intento resolvió.
    const examContent: Anthropic.ContentBlockParam[] = ctx.transcription
        // 18-oct-2026: en dos pasos, la transcripción reemplaza al archivo del examen.
        ? [{ type: "text", text: `${TRANSCRIPTION_HEADER}\n${ctx.transcription}` }]
        : [examBlock];
    const maxScore = ctx.maxTotalScore;
    // 26-nov-2026: con preguntas bonus el puntaje puede pasar del máximo; la
    // nota igual queda topada en 7,0 (percentageToGrade).
    const scoreCeiling = maxScore + rubricBonusTotal(ctx.criteria ?? []);
    const usage = { promptTokens: 0, completionTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };

    let retryNote: string | null = null;
    let run: Awaited<ReturnType<typeof runLlm>>;
    let reading: Extract<GraderReading, { ok: true }>;
    for (let attempt = 1; ; attempt++) {
        // El recordatorio va al final: no cambia el prefijo que cachea el proveedor.
        const retryBlocks: Anthropic.ContentBlockParam[] = retryNote ? [{ type: "text", text: retryNote }] : [];
        run = await runLlm({
            agentRole: "Grader",
            model,
            thinking: routing.thinking,
            effort: routing.effort,
            temperature: routing.temperature,
            // 27-sep-2026: el límite del profesor solo puede bajar el máximo por defecto.
            maxTokens: Math.min(cfg?.maxTokens ?? DEFAULT_MAX_TOKENS, DEFAULT_MAX_TOKENS),
            routingPolicyId: routing.policyId,
            system: systemPrompt,
            userPrompt: retryNote ? `${finalUserPrompt}\n\n${retryNote}` : finalUserPrompt,
            content: [pautaBlock, instructionsBlock, ...examContent, closingBlock, ...retryBlocks],
            assessmentId: ctx.assessmentId,
            submissionId: ctx.submissionId,
            professorId: ctx.professorId ?? null,
            tools: withTools ? { definitions: GRADING_TOOLS, run: runGradingTool } : undefined,
        });
        usage.promptTokens += run.promptTokens;
        usage.completionTokens += run.completionTokens;
        usage.cacheCreationTokens += run.cacheCreationTokens;
        usage.cacheReadTokens += run.cacheReadTokens;

        const result = readGraderResponse(run.text, ctx.criteria ?? [], scoreCeiling);
        if (result.ok) {
            reading = result;
            break;
        }
        if (attempt >= GRADER_MAX_ATTEMPTS) {
            await markTraceFailed(run.traceId, result.status, result.message);
            throw new Error(result.message);
        }
        await markTraceFailed(run.traceId, result.status, `${RETRIED_TRACE_PREFIX}${result.message}`);
        retryNote = GRADER_RETRY_NOTE;
    }

    const parsed = reading.parsed;
    const { holisticTotalScore, questionScores } = reading;

    // 27-sep-2026: la nota se calcula como lo define la pauta — suma de los
    // puntajes por pregunta. Solo si la IA puntuó TODAS las preguntas; si
    // falta alguna, sumar daría una nota artificialmente baja, así que se
    // usa el total holístico y queda registrado en totalSource.
    const hasAllQuestionScores = !!ctx.criteria && ctx.criteria.length > 0 && questionScores.length === ctx.criteria.length;
    const questionSum = Math.round(questionScores.reduce((sum, q) => sum + q.score, 0) * 100) / 100;
    const totalScore = hasAllQuestionScores ? Math.min(scoreCeiling, questionSum) : holisticTotalScore;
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
        // El que respondió: si el modelo de la ruta declinó, el de respaldo.
        modelUsed: run.modelUsed,
        subject: routing.subject,
        thinkingMode: run.effective.thinking,
        effort: run.effective.effort,
        temperature: run.effective.temperature,
        // 04-dic-2026: suma de los intentos (un reintento también se paga).
        ...usage,
        executionTimeMs,
        systemPromptUsed: systemPrompt,
        userPromptUsed: finalUserPrompt,
        questionScores,
        totalSource,
        holisticTotalScore,
        traceId: run.traceId,
        transcriptionUsed: ctx.transcription ?? null,
    };
}
