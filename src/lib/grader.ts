import Anthropic from "@anthropic-ai/sdk";
import { percentageToGrade } from "@/lib/grading";

export type ExamType = "math" | "humanities" | "general";

export interface RubricItem {
    id: string;
    name: string;
    description: string | null;
    referenceAnswer: string | null;
    maxScore: number;
}

export interface AIConfig {
    examType?: ExamType | "auto" | null;
    temperature?: number | null;
    passingPct?: number | null;
    systemPrompt?: string | null;
    extraContext?: string | null;
    model?: string | null;
    maxTokens?: number | null;
}

export interface GradingContext {
    assessmentTitle: string;
    assessmentDescription: string | null;
    courseName: string;
    rubric: RubricItem[];
    rubricFileUrl?: string | null;
    studentAnswer: string;
    passingPercentage?: number;
    aiConfig?: AIConfig | null;
}

export interface CriterionResult {
    rubricCriteriaId: string;
    score: number;
    feedback: string;
    chainOfThought: string;
}

export interface GradingResult {
    totalScore: number;
    maxScore: number;
    porcentaje: number;
    nota: number;
    generalFeedback: string;
    confidenceScore: number;
    examType: ExamType;
    criteria: CriterionResult[];
    modelUsed: string;
    promptTokens: number;
    completionTokens: number;
    executionTimeMs: number;
}

const MATH_KEYWORDS = [
    "cálculo", "calculo", "diferencial", "integral", "álgebra", "algebra",
    "ecuaciones", "matemática", "matematica", "trigonometría", "trigonometria",
    "derivada", "límite", "limite", "serie", "sucesión", "sucesion",
    "vectores", "matrices", "probabilidad", "estadística", "estadistica",
    "geometría", "geometria", "física", "fisica", "termodinámica", "termodinamica",
    "mecánica", "mecanica", "electromagnetismo", "química", "quimica",
];

const HUMANITIES_KEYWORDS = [
    "filosofía", "filosofia", "antropología", "antropologia", "historia",
    "ética", "etica", "sociología", "sociologia", "psicología", "psicologia",
    "literatura", "arte", "cultura", "política", "politica", "economía", "economia",
    "derecho", "religión", "religion", "teología", "teologia", "pedagogía", "pedagogia",
    "comunicación", "comunicacion", "lingüística", "linguistica", "geografía", "geografia",
];

export function detectExamType(
    title: string,
    description: string | null,
    courseName: string,
): ExamType {
    const text = `${title} ${description ?? ""} ${courseName}`.toLowerCase();

    let mathScore = 0;
    let humanitiesScore = 0;

    for (const kw of MATH_KEYWORDS) {
        if (text.includes(kw)) mathScore++;
    }
    for (const kw of HUMANITIES_KEYWORDS) {
        if (text.includes(kw)) humanitiesScore++;
    }

    if (mathScore > humanitiesScore) return "math";
    if (humanitiesScore > mathScore) return "humanities";
    return "general";
}

function buildSystemPrompt(examType: ExamType): string {
    const shared = `Eres un corrector de pruebas universitarias experto. Tu tarea es evaluar la respuesta de un estudiante según la rúbrica proporcionada. Debes ser justo, preciso y dar retroalimentación constructiva en español.`;

    if (examType === "math") {
        return `${shared}

MODO: Evaluación matemática/científica
- Verifica paso a paso los procedimientos matemáticos
- El proceso importa tanto como el resultado final: asigna puntaje parcial cuando el método es correcto aunque el resultado final sea erróneo
- Identifica errores aritméticos vs errores conceptuales (los conceptuales penalizan más)
- Valora la notación correcta, la organización lógica y la justificación de cada paso
- Para cálculo diferencial/integral: verifica reglas de derivación/integración, condiciones de contorno, simplificación
- Para ecuaciones diferenciales: verifica el método de solución, condiciones iniciales, verificación de la solución
- Sé riguroso y preciso en tu análisis`;
    }

    if (examType === "humanities") {
        return `${shared}

MODO: Evaluación de humanidades/ciencias sociales
- Evalúa la profundidad conceptual y la comprensión de ideas centrales
- Valora la calidad argumentativa: tesis clara, argumentos coherentes, evidencias pertinentes
- Considera el uso apropiado de vocabulario especializado y autores/teorías relevantes
- Para filosofía: evalúa rigor lógico, comprensión de corrientes filosóficas, capacidad de análisis crítico
- Para historia/antropología: evalúa contextualización, manejo de fuentes, análisis multicausal
- Aprecia la originalidad del pensamiento y la capacidad de síntesis
- El estilo y la coherencia del discurso también son criterios relevantes`;
    }

    return `${shared}

MODO: Evaluación general
- Evalúa tanto el contenido como la forma de presentar las respuestas
- Valora la comprensión de conceptos clave, la claridad y la organización
- Asigna puntaje parcial cuando hay comprensión parcial
- Da retroalimentación específica y constructiva`;
}

function buildUserPrompt(ctx: GradingContext, examType: ExamType): string {
    const criteriaList = ctx.rubric
        .map(
            (c, i) =>
                `CRITERIO ${i + 1}:
ID: ${c.id}
Nombre: ${c.name}
Descripción: ${c.description ?? "Sin descripción"}
Respuesta de referencia: ${c.referenceAnswer ?? "Sin respuesta de referencia"}
Puntaje máximo: ${c.maxScore}`,
        )
        .join("\n\n");

    const examTypeLabel =
        examType === "math"
            ? "matemática/científica"
            : examType === "humanities"
              ? "humanidades/ciencias sociales"
              : "general";

    return `EVALUACIÓN: ${ctx.assessmentTitle}
CURSO: ${ctx.courseName}
TIPO DE PRUEBA: ${examTypeLabel}
DESCRIPCIÓN: ${ctx.assessmentDescription ?? "Sin descripción"}

=== RÚBRICA DE EVALUACIÓN ===
${criteriaList}

=== RESPUESTA DEL ESTUDIANTE ===
${ctx.studentAnswer}

=== INSTRUCCIONES ===
Evalúa la respuesta del estudiante para CADA criterio de la rúbrica. Para cada criterio debes:
1. Analizar si la respuesta cumple con lo que se pide (razonamiento detallado)
2. Asignar un puntaje entre 0 y el máximo del criterio (pueden ser decimales)
3. Dar retroalimentación específica y constructiva

Responde ÚNICAMENTE con un objeto JSON válido con esta estructura exacta:
{
  "criterios": [
    {
      "id": "<ID exacto del criterio>",
      "razonamiento": "<análisis paso a paso de la respuesta para este criterio>",
      "puntaje": <número entre 0 y el máximo>,
      "feedback": "<retroalimentación para el estudiante>"
    }
  ],
  "retroalimentacion_general": "<comentario global sobre el desempeño del estudiante>",
  "confianza": <número entre 0 y 1 indicando tu confianza en la evaluación>
}`;
}

interface ClaudeGradingResponse {
    criterios: Array<{
        id: string;
        razonamiento: string;
        puntaje: number;
        feedback: string;
    }>;
    retroalimentacion_general: string;
    confianza: number;
}

const DEFAULT_MODEL = "claude-sonnet-4-6";

const DEFAULT_TEMPERATURE: Record<ExamType, number> = {
    math: 0.1,
    humanities: 0.3,
    general: 0.2,
};

export const AVAILABLE_MODELS = [
    { id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6 (Recomendado)" },
    { id: "claude-opus-4-8", label: "Claude Opus 4.8 (Más capaz, más lento)" },
    { id: "claude-haiku-4-5-20251001", label: "Claude Haiku 4.5 (Rápido, económico)" },
] as const;

export async function gradeSubmission(ctx: GradingContext): Promise<GradingResult> {
    const startTime = Date.now();
    const cfg = ctx.aiConfig;

    // Exam type: use config override or auto-detect
    const examType: ExamType =
        cfg?.examType && cfg.examType !== "auto"
            ? cfg.examType
            : detectExamType(ctx.assessmentTitle, ctx.assessmentDescription, ctx.courseName);

    const model = cfg?.model?.trim() || DEFAULT_MODEL;
    const temperature = cfg?.temperature != null ? cfg.temperature : DEFAULT_TEMPERATURE[examType];
    const passingPercentage = cfg?.passingPct ?? ctx.passingPercentage ?? 60;

    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    // Use custom system prompt if set, otherwise use built-in strategy
    const systemPrompt = cfg?.systemPrompt?.trim() || buildSystemPrompt(examType);
    const userPrompt = buildUserPrompt(ctx, examType);

    // Append extra context to user prompt if configured
    const finalUserPrompt = cfg?.extraContext?.trim()
        ? `${userPrompt}\n\n=== INSTRUCCIONES ADICIONALES ===\n${cfg.extraContext.trim()}`
        : userPrompt;

    const response = await client.messages.create({
        model,
        max_tokens: cfg?.maxTokens ?? 4096,
        temperature,
        system: systemPrompt,
        messages: [{ role: "user", content: finalUserPrompt }],
    });

    const rawText =
        response.content[0]?.type === "text" ? response.content[0].text : "";

    // Extract JSON from the response (may be wrapped in markdown code block)
    const jsonMatch = rawText.match(/```json\s*([\s\S]*?)```/) ??
        rawText.match(/```\s*([\s\S]*?)```/) ?? [null, rawText];
    const jsonText = (jsonMatch[1] ?? rawText).trim();

    let parsed: ClaudeGradingResponse;
    try {
        parsed = JSON.parse(jsonText) as ClaudeGradingResponse;
    } catch {
        throw new Error(`Claude returned invalid JSON: ${rawText.slice(0, 200)}`);
    }

    // Map results back to rubric items
    const maxScore = ctx.rubric.reduce((sum, c) => sum + c.maxScore, 0);
    let totalScore = 0;
    const criteria: CriterionResult[] = [];

    for (const rubricItem of ctx.rubric) {
        const match = parsed.criterios.find((c) => c.id === rubricItem.id);
        if (!match) continue;

        const clampedScore = Math.max(0, Math.min(rubricItem.maxScore, match.puntaje));
        totalScore += clampedScore;

        criteria.push({
            rubricCriteriaId: rubricItem.id,
            score: clampedScore,
            feedback: match.feedback ?? "",
            chainOfThought: match.razonamiento ?? "",
        });
    }

    const porcentaje = maxScore > 0 ? (totalScore / maxScore) * 100 : 0;
    const nota = percentageToGrade(porcentaje, passingPercentage);
    const executionTimeMs = Date.now() - startTime;

    return {
        totalScore,
        maxScore,
        porcentaje,
        nota,
        generalFeedback: parsed.retroalimentacion_general ?? "",
        confidenceScore: Math.max(0, Math.min(1, parsed.confianza ?? 0.8)),
        examType,
        criteria,
        modelUsed: model,
        promptTokens: response.usage.input_tokens,
        completionTokens: response.usage.output_tokens,
        executionTimeMs,
    };
}
