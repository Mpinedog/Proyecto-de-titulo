// Agente Router: decide, antes de calificar, qué tipo de examen es la
// evaluación, qué modelo LLM usar y con qué temperature. Hoy formaliza como
// un agente explícito la misma lógica que antes vivía escondida dentro de
// detectExamType()/gradeSubmission() en grader.ts — no cambia ningún
// resultado observable, solo desacopla "quién decide" de "quién califica".
//
// No enruta todavía por pregunta/criterio individual (una sola llamada a la
// API por submission, ver grader.ts), solo por evaluación completa — ver
// CLAUDE.md §4 y docs/grading-conventions-skill/SKILL.md §1 sobre el
// alcance actual de este mecanismo, y docs/TODO_DESARROLLO_ExamAI.md
// (ítem 2 de OE4, 21-sep-2026) sobre por qué se descartó el enrutamiento
// por pregunta.
//
// 21-sep-2026: la decisión de examType ya no se basa solo en keywords del
// título/descripción/curso — cuando la evaluación tiene una lista de
// preguntas ya extraída de la pauta (ctx.criteria, ver pautaStructure.ts),
// se clasifica CADA pregunta por separado y se agrega el resultado. Esto
// sigue siendo una sola decisión a nivel de examen completo (sigue siendo
// una sola llamada al Grader), pero con una señal mucho más fina que el
// título del curso — y de paso permite detectar exámenes "mixtos" (con
// preguntas de varios tipos) y avisarle al Grader para que combine ambas
// guías de corrección en el mismo prompt (ver `mixed` en RoutingResult y
// buildSystemPrompt() en grader.ts).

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

// 21-sep-2026: lista de preguntas ya extraída de la pauta (ver
// pautaStructure.ts), usada para clasificar el examType con más precisión
// que el título/descripción solos. Es opcional — si no viene (evaluación
// sin pauta estructurada aún, o extracción falló), el Router cae de vuelta
// al detector por título (comportamiento anterior).
export interface RoutingCriterion {
    name: string;
    description: string | null;
}

export interface RoutingContext {
    assessmentTitle: string;
    assessmentDescription: string | null;
    courseName: string;
    aiConfig?: AIConfig | null;
    criteria?: RoutingCriterion[];
}

export interface RoutingResult {
    examType: ExamType;
    selectedModel: string;
    temperature: number;
    reasoning: string;
    // 21-sep-2026: true cuando la pauta tiene preguntas de más de un tipo
    // (math + humanities) en proporciones significativas — le indica a
    // gradeSubmission() que combine ambas guías de corrección en el mismo
    // system prompt en vez de usar solo la de `examType`. Sigue siendo una
    // sola llamada a la API (ver nota de alcance arriba); esto no cambia
    // cuántas llamadas se hacen, solo qué instrucciones recibe esa llamada.
    mixed: boolean;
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

// Clasifica una sola pregunta por keywords en su nombre+descripción — misma
// lista de keywords que detectExamType(), pero aplicada pregunta por
// pregunta en vez de al examen completo. "general" si no matchea ninguna
// lista (pregunta sin señal clara, o de otro tipo).
function classifyCriterion(c: RoutingCriterion): ExamType {
    const text = `${c.name} ${c.description ?? ""}`.toLowerCase();
    let mathScore = 0;
    let humanitiesScore = 0;
    for (const kw of MATH_KEYWORDS) if (text.includes(kw)) mathScore++;
    for (const kw of HUMANITIES_KEYWORDS) if (text.includes(kw)) humanitiesScore++;
    if (mathScore > humanitiesScore) return "math";
    if (humanitiesScore > mathScore) return "humanities";
    return "general";
}

export interface CriteriaExamTypeResult {
    examType: ExamType;
    mixed: boolean;
    mathCount: number;
    humanitiesCount: number;
    generalCount: number;
}

// Umbral para considerar un examen "mixto": el tipo minoritario (math o
// humanities) debe representar al menos este % de las preguntas
// clasificadas (con señal, o sea sin contar "general") para que valga la
// pena combinar ambas guías de corrección en el prompt. Por debajo de eso
// se asume que son 1-2 preguntas sueltas con vocabulario ambiguo, no un
// examen realmente mixto, y se usa el tipo mayoritario solo.
const MIXED_THRESHOLD = 0.25;

/**
 * Clasifica el examType agregando la clasificación de cada pregunta de la
 * pauta (más preciso que detectExamType() sobre el título/descripción del
 * examen, que no ve el contenido real de las preguntas). También detecta si
 * el examen mezcla tipos en proporciones significativas (`mixed`), para que
 * el Grader use un prompt híbrido en vez de forzar un solo modo de
 * corrección. Si ninguna pregunta tiene señal de tipo (todas "general"),
 * cae a "general" sin marcar mixed.
 */
export function detectExamTypeFromCriteria(criteria: RoutingCriterion[]): CriteriaExamTypeResult {
    let mathCount = 0;
    let humanitiesCount = 0;
    let generalCount = 0;

    for (const c of criteria) {
        const type = classifyCriterion(c);
        if (type === "math") mathCount++;
        else if (type === "humanities") humanitiesCount++;
        else generalCount++;
    }

    const classified = mathCount + humanitiesCount;
    const examType: ExamType =
        mathCount > humanitiesCount ? "math" : humanitiesCount > mathCount ? "humanities" : "general";

    const minority = Math.min(mathCount, humanitiesCount);
    const mixed = classified > 0 && minority > 0 && minority / classified >= MIXED_THRESHOLD;

    return { examType, mixed, mathCount, humanitiesCount, generalCount };
}

const DEFAULT_MODEL = "claude-sonnet-4-6";

const DEFAULT_TEMPERATURE: Record<ExamType, number> = {
    math: 0.1,
    humanities: 0.3,
    general: 0.2,
};

/**
 * Decide examType/modelo/temperature para una evaluación completa, antes de
 * llamar a gradeSubmission(). Config explícita de la evaluación siempre gana
 * sobre cualquier detección automática. Cuando examType no viene fijado a
 * mano, la detección automática usa — en este orden de preferencia — la
 * clasificación por pregunta (ctx.criteria, más precisa) si hay preguntas
 * disponibles, y si no, cae al detector por título/descripción/curso de
 * siempre (detectExamType). Ver detectExamTypeFromCriteria() más arriba
 * para el criterio de "examen mixto".
 */
export function routeSubmission(ctx: RoutingContext): RoutingResult {
    const cfg = ctx.aiConfig;

    const examTypeIsExplicit = !!(cfg?.examType && cfg.examType !== "auto");
    const hasCriteria = !!ctx.criteria && ctx.criteria.length > 0;
    const criteriaResult = !examTypeIsExplicit && hasCriteria
        ? detectExamTypeFromCriteria(ctx.criteria!)
        : null;

    const examType: ExamType = examTypeIsExplicit
        ? (cfg!.examType as ExamType)
        : criteriaResult
          ? criteriaResult.examType
          : detectExamType(ctx.assessmentTitle, ctx.assessmentDescription, ctx.courseName);

    // mixed solo se marca cuando la detección vino de las preguntas reales
    // de la pauta — el detector por título no tiene suficiente señal para
    // afirmar que el examen mezcla tipos.
    const mixed = !examTypeIsExplicit && !!criteriaResult?.mixed;

    const modelIsExplicit = !!cfg?.model?.trim();
    const selectedModel = modelIsExplicit ? cfg!.model!.trim() : DEFAULT_MODEL;

    const temperatureIsExplicit = cfg?.temperature != null;
    const temperature = temperatureIsExplicit ? cfg!.temperature! : DEFAULT_TEMPERATURE[examType];

    const examTypeReasoning = examTypeIsExplicit
        ? `Tipo de examen "${examType}" fijado explícitamente en la configuración de la evaluación.`
        : criteriaResult
          ? `Tipo de examen "${examType}" detectado agregando la clasificación de cada pregunta de la pauta (${criteriaResult.mathCount} math, ${criteriaResult.humanitiesCount} humanities, ${criteriaResult.generalCount} general)${mixed ? " — examen mixto, se combinan ambas guías de corrección en el prompt" : ""}.`
          : `Tipo de examen "${examType}" auto-detectado por keywords en título/descripción/curso (sin lista de preguntas de la pauta disponible todavía).`;

    const reasoning = [
        examTypeReasoning,
        modelIsExplicit
            ? `Modelo "${selectedModel}" fijado explícitamente en la configuración de la evaluación.`
            : `Modelo "${selectedModel}" (default del sistema, sin override configurado).`,
        temperatureIsExplicit
            ? `Temperature ${temperature} fijada explícitamente en la configuración de la evaluación.`
            : `Temperature ${temperature} (default para tipo "${examType}").`,
    ].join(" ");

    return { examType, selectedModel, temperature, reasoning, mixed };
}
