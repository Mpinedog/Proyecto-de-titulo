// Agente Router: decide, antes de calificar, qué tipo de examen es la
// evaluación, qué modelo LLM usar y con qué temperature. Hoy formaliza como
// un agente explícito la misma lógica que antes vivía escondida dentro de
// detectExamType()/gradeSubmission() en grader.ts — no cambia ningún
// resultado observable, solo desacopla "quién decide" de "quién califica".
//
// No enruta todavía por pregunta/criterio individual, solo por evaluación
// completa (ver CLAUDE.md §4 y docs/grading-conventions-skill/SKILL.md §1
// sobre el alcance actual de este mecanismo).

export type ExamType = "math" | "humanities" | "general";

export interface AIConfig {
    examType?: ExamType | "auto" | null;
    temperature?: number | null;
    passingPct?: number | null;
    systemPrompt?: string | null;
    extraContext?: string | null;
    model?: string | null;
    maxTokens?: number | null;
}

export interface RoutingContext {
    assessmentTitle: string;
    assessmentDescription: string | null;
    courseName: string;
    aiConfig?: AIConfig | null;
}

export interface RoutingResult {
    examType: ExamType;
    selectedModel: string;
    temperature: number;
    reasoning: string;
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

const DEFAULT_MODEL = "claude-sonnet-4-6";

const DEFAULT_TEMPERATURE: Record<ExamType, number> = {
    math: 0.1,
    humanities: 0.3,
    general: 0.2,
};

/**
 * Decide examType/modelo/temperature para una evaluación completa, antes de
 * llamar a gradeSubmission(). Hoy es una formalización 1:1 de lo que hacía
 * gradeSubmission() internamente (config explícita de la evaluación siempre
 * gana sobre el default) — no es todavía una selección "inteligente" nueva.
 */
export function routeSubmission(ctx: RoutingContext): RoutingResult {
    const cfg = ctx.aiConfig;

    const examTypeIsExplicit = !!(cfg?.examType && cfg.examType !== "auto");
    const examType: ExamType = examTypeIsExplicit
        ? (cfg!.examType as ExamType)
        : detectExamType(ctx.assessmentTitle, ctx.assessmentDescription, ctx.courseName);

    const modelIsExplicit = !!cfg?.model?.trim();
    const selectedModel = modelIsExplicit ? cfg!.model!.trim() : DEFAULT_MODEL;

    const temperatureIsExplicit = cfg?.temperature != null;
    const temperature = temperatureIsExplicit ? cfg!.temperature! : DEFAULT_TEMPERATURE[examType];

    const reasoning = [
        examTypeIsExplicit
            ? `Tipo de examen "${examType}" fijado explícitamente en la configuración de la evaluación.`
            : `Tipo de examen "${examType}" auto-detectado por keywords en título/descripción/curso.`,
        modelIsExplicit
            ? `Modelo "${selectedModel}" fijado explícitamente en la configuración de la evaluación.`
            : `Modelo "${selectedModel}" (default del sistema, sin override configurado).`,
        temperatureIsExplicit
            ? `Temperature ${temperature} fijada explícitamente en la configuración de la evaluación.`
            : `Temperature ${temperature} (default para tipo "${examType}").`,
    ].join(" ");

    return { examType, selectedModel, temperature, reasoning };
}
