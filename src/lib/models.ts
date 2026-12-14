// 27-sep-2026: catálogo único de modelos que usa la app: proveedor, nombre,
// precios y qué parámetros acepta cada uno. Antes los ids estaban escritos a
// mano en grader.ts, router.ts, pautaStructure.ts, el selector de la
// evaluación y la tabla de precios del panel de admin (con precios viejos).
//
// 27-sep-2026 (tarde): se suman OpenAI (GPT) y Google (Gemini) para que el
// benchmark compare proveedores y la tabla de ruteo pueda quedarse con el
// mejor de cualquiera de ellos en cada asignatura. La llamada a cada
// proveedor está en src/lib/llmRun.ts.
//
// Importante: no todos los modelos aceptan los mismos parámetros. Sonnet 5,
// Opus 5, Opus 4.8 y los GPT rechazan `temperature`; en Gemini 3 Google
// recomienda no cambiarla. El razonamiento extendido se pide distinto en cada
// proveedor. resolveGenerationParams() arma los parámetros correctos para cada
// modelo y anota lo que omite.
//
// Precios en USD por millón de tokens, verificados el 27-sep-2026 en la
// documentación oficial de cada proveedor:
// - Anthropic: escritura en caché = 1,25× la entrada (TTL 5 min); lectura = 0,1×.
// - OpenAI y Google: la caché es automática (sin recargo por escribir); la
//   lectura tiene su propio precio.

// 06-nov-2026: "bedrock" = Amazon Bedrock (API Converse). Sus modelos no están
// fijos en este archivo: los agrega el ADMIN en /admin/modelos (tabla
// bedrock_models) y el servidor los registra con setDynamicModels().
export type Provider = "anthropic" | "openai" | "google" | "bedrock";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
export type ThinkingMode = "off" | "adaptive";

export const PROVIDERS: Record<Provider, { label: string; envKey: string }> = {
    anthropic: { label: "Anthropic (Claude)", envKey: "ANTHROPIC_API_KEY" },
    openai: { label: "OpenAI (GPT)", envKey: "OPENAI_API_KEY" },
    google: { label: "Google (Gemini)", envKey: "GEMINI_API_KEY" },
    bedrock: { label: "Amazon Bedrock", envKey: "BEDROCK_API_KEY" },
};

/** Lo propio de un modelo de Bedrock (ver BedrockModel en schema.prisma). */
export interface BedrockInfo {
    modelId: string;
    region: string;
    supportsImages: boolean;
    documentMode: "no" | "texto" | "visual";
    supportsTools: boolean;
    maxOutputTokens: number;
}

/** Precios en US$ por millón de tokens. */
export interface Pricing {
    input: number;
    output: number;
    cacheWrite: number;
    cacheRead: number;
}

export interface PricingChange {
    /** Instante desde el que rige (ISO 8601). */
    from: string;
    pricing: Pricing;
}

// 13-dic-2026: Google sube Gemini 3.6 Flash y 3.8 Flash a $1,50 / $7,50 desde el
// 1-ene-2027 (aistudio.google.com/docs/pricing, verificado el 13-dic-2026). Rige
// desde la medianoche UTC: si Google lo aplica más tarde, el error es cobrar unas
// horas de más, que para el tope de gasto es el lado seguro.
const GEMINI_FLASH_2027: PricingChange[] = [
    { from: "2027-01-01T00:00:00Z", pricing: { input: 1.5, output: 7.5, cacheWrite: 1.5, cacheRead: 0.15 } },
];

export interface ModelInfo {
    id: string;
    label: string;
    provider: Provider;
    // Ids alternativos que pueden aparecer en datos antiguos (p. ej. snapshots con fecha).
    aliases?: string[];
    generation: "actual" | "anterior";
    // Modelo en vista previa: el proveedor puede cambiarlo o retirarlo.
    preview?: boolean;
    pricing: Pricing;
    // 13-dic-2026: cambios de precio programados por el proveedor. Cada llamada se
    // cobra con el precio vigente cuando ocurrió (pricingAt), no con el de hoy.
    pricingChanges?: PricingChange[];
    pricingNote?: string;
    // Gemini: acepta thinkingLevel "MINIMAL" (verificado con la API). Gemini 3.8 Flash no.
    minimalThinking?: boolean;
    supportsTemperature: boolean;
    // Cómo se pide el razonamiento extendido:
    //   "adaptive": Claude 4.6+, thinking {type: "adaptive"}
    //   "budget":   Haiku 4.5, thinking {type: "enabled", budget_tokens}
    //   "effort":   OpenAI, reasoning.effort (none … max)
    //   "level":    Gemini 3, thinkingConfig.thinkingLevel (minimal … high)
    thinkingStyle: "adaptive" | "budget" | "effort" | "level";
    // true: el modelo razona aunque no se pida (para apagarlo hay que pedirlo).
    thinksByDefault: boolean;
    // Si se puede apagar el razonamiento. "hasta-high": solo con effort <= high.
    canDisableThinking: boolean | "hasta-high";
    // Por defecto la respuesta no trae el razonamiento; hay que pedir el resumen.
    thinkingHiddenByDefault: boolean;
    efforts: Effort[];
    // Modelo al que la API reintenta si este rechaza la solicitud (refusal).
    refusalFallback?: string;
    // 06-nov-2026: solo en modelos de Bedrock.
    bedrock?: BedrockInfo;
}

const ALL_EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

export const MODELS: ModelInfo[] = [
    // ── Anthropic ────────────────────────────────────────────────────────────
    {
        id: "claude-sonnet-5",
        label: "Claude Sonnet 5",
        provider: "anthropic",
        generation: "actual",
        pricing: { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.2 },
        supportsTemperature: false,
        thinkingStyle: "adaptive",
        thinksByDefault: true,
        canDisableThinking: true,
        thinkingHiddenByDefault: true,
        efforts: ALL_EFFORTS,
    },
    {
        id: "claude-opus-5",
        label: "Claude Opus 5",
        provider: "anthropic",
        generation: "actual",
        pricing: { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
        supportsTemperature: false,
        thinkingStyle: "adaptive",
        thinksByDefault: true,
        canDisableThinking: "hasta-high",
        thinkingHiddenByDefault: true,
        efforts: ALL_EFFORTS,
        refusalFallback: "claude-opus-4-8",
    },
    {
        id: "claude-haiku-4-5",
        label: "Claude Haiku 4.5",
        provider: "anthropic",
        aliases: ["claude-haiku-4-5-20251001"],
        generation: "actual",
        pricing: { input: 1, output: 5, cacheWrite: 1.25, cacheRead: 0.1 },
        supportsTemperature: true,
        thinkingStyle: "budget",
        thinksByDefault: false,
        canDisableThinking: true,
        thinkingHiddenByDefault: false,
        efforts: [],
    },
    {
        id: "claude-sonnet-4-6",
        label: "Claude Sonnet 4.6",
        provider: "anthropic",
        generation: "anterior",
        pricing: { input: 3, output: 15, cacheWrite: 3.75, cacheRead: 0.3 },
        supportsTemperature: true,
        thinkingStyle: "adaptive",
        thinksByDefault: false,
        canDisableThinking: true,
        thinkingHiddenByDefault: false,
        efforts: ["low", "medium", "high", "max"],
    },
    {
        id: "claude-opus-4-8",
        label: "Claude Opus 4.8",
        provider: "anthropic",
        generation: "anterior",
        pricing: { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
        supportsTemperature: false,
        thinkingStyle: "adaptive",
        thinksByDefault: false,
        canDisableThinking: true,
        thinkingHiddenByDefault: true,
        efforts: ALL_EFFORTS,
    },
    // ── OpenAI (API Responses) ───────────────────────────────────────────────
    // GPT-6: razonan siempre según reasoning.effort; Sol y Luna aceptan "none"
    // (sin razonamiento), Astra no. No aceptan temperatura.
    {
        id: "gpt-6-astra",
        label: "GPT-6 Astra",
        provider: "openai",
        generation: "actual",
        pricing: { input: 10, output: 50, cacheWrite: 10, cacheRead: 1 },
        supportsTemperature: false,
        thinkingStyle: "effort",
        thinksByDefault: true,
        canDisableThinking: false,
        thinkingHiddenByDefault: true,
        efforts: ALL_EFFORTS,
    },
    {
        id: "gpt-6-sol",
        label: "GPT-6 Sol",
        provider: "openai",
        generation: "actual",
        pricing: { input: 2, output: 10, cacheWrite: 2, cacheRead: 0.2 },
        supportsTemperature: false,
        thinkingStyle: "effort",
        thinksByDefault: true,
        canDisableThinking: true,
        thinkingHiddenByDefault: true,
        efforts: ALL_EFFORTS,
    },
    {
        id: "gpt-6-luna",
        label: "GPT-6 Luna",
        provider: "openai",
        generation: "actual",
        pricing: { input: 0.1, output: 0.5, cacheWrite: 0.1, cacheRead: 0.01 },
        supportsTemperature: false,
        thinkingStyle: "effort",
        thinksByDefault: true,
        canDisableThinking: true,
        thinkingHiddenByDefault: true,
        efforts: ALL_EFFORTS,
    },
    // ── Google (Gemini API) ──────────────────────────────────────────────────
    // Gemini 3: razonan siempre (por defecto nivel "high"); no se puede apagar,
    // lo mínimo que se usa es "low". Google recomienda no cambiar la
    // temperatura (1.0) en Gemini 3. Precios con prompts de hasta 200k tokens.
    // 21-nov-2026: Gemini 4 Hydrogen (lanzado el 12-nov-2026), el sucesor de la
    // línea Flash. Precio único en toda la ventana de 1M tokens; la caché es
    // implícita (lectura a $0,075). Razona por defecto en nivel "high" (también
    // acepta "xhigh", que la app todavía no pide: se mapea a "high"). Id
    // verificado con la API el 21-nov-2026 (responde modelVersion gemini-4-hydrogen).
    {
        id: "gemini-4-hydrogen",
        label: "Gemini 4 Hydrogen",
        provider: "google",
        generation: "actual",
        pricing: { input: 1.5, output: 7.5, cacheWrite: 1.5, cacheRead: 0.075 },
        pricingNote: "Precio único en toda la ventana de 1M tokens; la salida incluye el razonamiento (nivel alto por defecto).",
        supportsTemperature: false,
        thinkingStyle: "level",
        thinksByDefault: true,
        canDisableThinking: false,
        thinkingHiddenByDefault: true,
        efforts: ["low", "medium", "high"],
    },
    {
        id: "gemini-3.1-pro-preview",
        label: "Gemini 3.1 Pro (preview)",
        provider: "google",
        generation: "actual",
        preview: true,
        pricing: { input: 2, output: 12, cacheWrite: 2, cacheRead: 0.2 },
        pricingNote: "Precio con prompts de hasta 200k tokens (sobre eso, $4 / $18).",
        supportsTemperature: false,
        thinkingStyle: "level",
        thinksByDefault: true,
        canDisableThinking: false,
        thinkingHiddenByDefault: true,
        efforts: ["low", "medium", "high"],
    },
    {
        id: "gemini-3.8-flash",
        label: "Gemini 3.8 Flash",
        provider: "google",
        generation: "actual",
        pricing: { input: 0.75, output: 3.75, cacheWrite: 0.75, cacheRead: 0.075 },
        pricingChanges: GEMINI_FLASH_2027,
        pricingNote: "Precio vigente hasta el 31-dic-2026; desde el 1-ene-2027, $1,50 / $7,50.",
        supportsTemperature: false,
        thinkingStyle: "level",
        thinksByDefault: true,
        canDisableThinking: false,
        thinkingHiddenByDefault: true,
        efforts: ["low", "medium", "high"],
    },
    // 10-oct-2026: Gemini más baratos, para el benchmark. Todos leen PDF
    // directo y responden en el nivel gratuito de la API (20 peticiones por
    // día por modelo). Precios del catálogo público al 05-oct-2026.
    {
        id: "gemini-3.7-flash",
        // 13-dic-2026: Google atiende este identificador con gemini-3.8-flash
        // (aistudio.google.com/docs/deprecations) y ya no le publica precio propio.
        label: "Gemini 3.7 Flash",
        provider: "google",
        generation: "actual",
        pricing: { input: 0.75, output: 3.75, cacheWrite: 0.75, cacheRead: 0.075 },
        pricingChanges: GEMINI_FLASH_2027,
        pricingNote: "Google lo atiende con Gemini 3.8 Flash; se usa ese precio (vigente hasta el 31-dic-2026; desde el 1-ene-2027, $1,50 / $7,50).",
        supportsTemperature: false,
        thinkingStyle: "level",
        thinksByDefault: true,
        canDisableThinking: false,
        thinkingHiddenByDefault: true,
        efforts: ["low", "medium", "high"],
    },
    {
        id: "gemini-3.6-flash",
        label: "Gemini 3.6 Flash",
        provider: "google",
        generation: "actual",
        pricing: { input: 0.75, output: 3.75, cacheWrite: 0.75, cacheRead: 0.075 },
        // 08-nov-2026: confirmado en la página de precios de Google (aistudio.google.com/docs/pricing).
        pricingChanges: GEMINI_FLASH_2027,
        pricingNote: "Precio vigente hasta el 31-dic-2026; desde el 1-ene-2027, $1,50 / $7,50.",
        minimalThinking: true,
        supportsTemperature: false,
        thinkingStyle: "level",
        thinksByDefault: true,
        canDisableThinking: false,
        thinkingHiddenByDefault: true,
        efforts: ["low", "medium", "high"],
    },
    {
        id: "gemini-3.5-flash",
        // 31-oct-2026: Google redirige este identificador a gemini-3.6-flash (changelog:
        // 8-oct-2026; la API responde modelVersion gemini-3.6-flash). Se conserva por las
        // políticas y ejecuciones que lo nombran, con el precio del modelo que responde.
        label: "Gemini 3.5 Flash (redirige a 3.6)",
        provider: "google",
        generation: "actual",
        pricing: { input: 0.75, output: 3.75, cacheWrite: 0.75, cacheRead: 0.075 },
        pricingChanges: GEMINI_FLASH_2027,
        pricingNote: "Google lo atiende con Gemini 3.6 Flash; se usa ese precio (vigente hasta el 31-dic-2026; desde el 1-ene-2027, $1,50 / $7,50).",
        minimalThinking: true,
        supportsTemperature: false,
        thinkingStyle: "level",
        thinksByDefault: true,
        canDisableThinking: false,
        thinkingHiddenByDefault: true,
        efforts: ["low", "medium", "high"],
    },
    {
        id: "gemini-3.5-flash-lite",
        label: "Gemini 3.5 Flash Lite",
        provider: "google",
        generation: "actual",
        pricing: { input: 0.3, output: 2.5, cacheWrite: 0.3, cacheRead: 0.03 },
        supportsTemperature: false,
        thinkingStyle: "level",
        thinksByDefault: true,
        canDisableThinking: false,
        thinkingHiddenByDefault: true,
        efforts: ["low", "medium", "high"],
    },
    {
        id: "gemini-3.1-flash-lite",
        label: "Gemini 3.1 Flash Lite",
        provider: "google",
        generation: "actual",
        pricing: { input: 0.25, output: 1.5, cacheWrite: 0.25, cacheRead: 0.025 },
        supportsTemperature: false,
        thinkingStyle: "level",
        thinksByDefault: true,
        canDisableThinking: false,
        thinkingHiddenByDefault: true,
        efforts: ["low", "medium", "high"],
    },
    {
        id: "gemini-3-flash-preview",
        label: "Gemini 3 Flash (preview)",
        provider: "google",
        generation: "actual",
        preview: true,
        pricing: { input: 0.5, output: 3, cacheWrite: 0.5, cacheRead: 0.05 },
        supportsTemperature: false,
        thinkingStyle: "level",
        thinksByDefault: true,
        canDisableThinking: false,
        thinkingHiddenByDefault: true,
        efforts: ["low", "medium", "high"],
    },
];

// Modelo con que nacen las políticas de la tabla de ruteo (routingPolicies.ts).
// 31-oct-2026: pasa de Claude Sonnet 4.6 a Gemini 3.5 Flash, el más cercano al
// corrector humano en el benchmark del 10 al 12-oct (Álgebra Lineal, 8 pruebas:
// error por pregunta 0,49 frente a 1,08 de Sonnet 4.6) y que no depende del
// saldo de Anthropic. Solo afecta a políticas nuevas: las que ya están en la
// base se cambian ahí (source = "benchmark").
// 31-oct-2026: identificador real, gemini-3.6-flash (3.5 Flash se redirige a él).
export const DEFAULT_MODEL = "gemini-3.6-flash";

// Agente de pauta (leer la pauta y clasificar la asignatura).
// 11-oct-2026: ya no es un solo modelo fijo. Se prueban en este orden y se usa
// el primero que responda: si el proveedor del primero falla (sin saldo, cuota,
// caída), la pauta se lee con el siguiente, de otro proveedor. La variable de
// entorno PAUTA_MODEL (ids separados por coma) reemplaza esta lista; ver
// pautaModelChain() en pautaStructure.ts.
// 31-oct-2026: Gemini primero (antes Claude Sonnet 4.6). Con la cuenta de
// Anthropic sin saldo, cada pauta gastaba un intento fallido antes de llegar a
// Gemini; además la tabla de ruteo ya corrige con Gemini 3.5 Flash.
// 07-nov-2026: sin Claude Sonnet 4.6. La cuenta de Anthropic no tiene saldo
// (se vio en la demo del 4-nov), así que ese respaldo siempre fallaba. Si se
// vuelve a cargar saldo, agregarlo aquí o en PAUTA_MODEL en Vercel.
export const PAUTA_MODELS = ["gemini-3.6-flash", "gemini-3.8-flash"];

// Agente de Ingesta (corrección en dos pasos, src/lib/transcriber.ts).
// 18-oct-2026: un solo modelo, sin lista de respaldo: en el benchmark del 12-oct
// fue el único que copió exactos los 7 resultados verificados a mano; los demás
// encontraron 2 de 7 o menos. Si falla, la corrección se hace en un paso con el
// archivo del examen, no con un transcriptor peor. La variable de entorno
// TRANSCRIBE_MODEL lo reemplaza.
export const TRANSCRIBE_MODEL = "gemini-3.6-flash";

// Máximo de tokens de la respuesta por defecto (antes 4096: una corrección
// real usó 3242 y quedaba al borde de cortarse). El límite por profesor
// (User.maxTokensPerCorrection) solo puede bajarlo: sobre ~21.000 tokens el SDK
// de Anthropic exige streaming, y las llamadas de la app no usan streaming.
export const DEFAULT_MAX_TOKENS = 16000;

// 06-nov-2026: modelos que vienen de la base (Bedrock). Solo existen en el
// servidor, después de ensureModelCatalog() (bedrockCatalog.ts); en el
// navegador esta lista está vacía y modelLabel() muestra el id.
let dynamicModels: ModelInfo[] = [];

export function setDynamicModels(models: ModelInfo[]): void {
    dynamicModels = models;
}

/** Catálogo completo: los modelos fijos y los de Bedrock registrados. */
export function catalogModels(): ModelInfo[] {
    return [...MODELS, ...dynamicModels];
}

export const BEDROCK_PREFIX = "bedrock:";

export function getModel(id: string | null | undefined): ModelInfo | undefined {
    if (!id) return undefined;
    return MODELS.find((m) => m.id === id || m.aliases?.includes(id)) ?? dynamicModels.find((m) => m.id === id);
}

/** El modelo puede llamar herramientas de cálculo (hay adaptador del ciclo): Gemini y los de Bedrock que lo declaran. */
export function supportsToolLoop(id: string | null | undefined): boolean {
    const m = getModel(id);
    return m?.provider === "google" || (m?.provider === "bedrock" && !!m.bedrock?.supportsTools);
}

/**
 * El modelo puede leer un examen escaneado (PDF de imágenes). Los modelos
 * fijos sí; uno de Bedrock solo si se declaró que ve las páginas del PDF.
 */
export function canReadScannedPdf(id: string | null | undefined): boolean {
    const m = getModel(id);
    if (!m) return true;
    return m.provider !== "bedrock" || m.bedrock?.documentMode === "visual";
}

export function modelLabel(id: string | null | undefined): string {
    return getModel(id)?.label ?? id ?? "—";
}

export function providerLabel(provider: Provider): string {
    return PROVIDERS[provider].label;
}

/** Clase de badge (Bootstrap) según el proveedor del modelo, para distinguirlos en listas. */
export function modelBadgeClass(id: string | null | undefined): string {
    const provider = getModel(id)?.provider;
    if (provider === "anthropic") return "bg-primary-subtle text-primary";
    if (provider === "openai") return "bg-success-subtle text-success";
    if (provider === "google") return "bg-info-subtle text-info";
    if (provider === "bedrock") return "bg-warning-subtle text-warning-emphasis";
    return "bg-secondary-subtle text-secondary";
}

/** Modelos del catálogo agrupados por proveedor (para los selectores). */
export function modelsByProvider(): Array<{ provider: Provider; label: string; models: ModelInfo[] }> {
    return (Object.keys(PROVIDERS) as Provider[]).map((provider) => ({
        provider,
        label: PROVIDERS[provider].label,
        models: catalogModels().filter((m) => m.provider === provider),
    }));
}

const EFFORT_LABELS: Record<Effort, string> = {
    low: "bajo",
    medium: "medio",
    high: "alto",
    xhigh: "muy alto",
    max: "máximo",
};

/** Etiqueta en español del esfuerzo (null si no se fijó: el modelo usa el suyo). */
export function effortLabel(effort: string | null | undefined): string | null {
    return effort ? (EFFORT_LABELS[effort as Effort] ?? effort) : null;
}

export function thinkingLabel(mode: string | null | undefined): string {
    return mode === "adaptive" ? "con razonamiento extendido" : "sin razonamiento extendido";
}

export interface TokenUsage {
    // Entrada sin contar la caché (lo que se cobra a precio completo).
    promptTokens: number;
    // Salida, incluido el razonamiento (se cobra como salida en los tres proveedores).
    completionTokens: number;
    cacheCreationTokens?: number;
    cacheReadTokens?: number;
    /** Cuándo ocurrió la llamada, para usar el precio de ese momento. Sin dato: ahora. */
    createdAt?: Date | string | null;
}

/** Precio vigente del modelo en un instante (por defecto, ahora). */
export function pricingAt(model: ModelInfo, at: Date | string | null = null): Pricing {
    const t = at == null ? Date.now() : new Date(at).getTime();
    let current = model.pricing;
    let since = -Infinity;
    for (const c of model.pricingChanges ?? []) {
        const from = Date.parse(c.from);
        if (from <= t && from > since) {
            current = c.pricing;
            since = from;
        }
    }
    return current;
}

/**
 * Tramos de tiempo con precios constantes en todo el catálogo, para sumar tokens
 * con groupBy sin mezclar precios: dentro de un tramo, sumar y luego costear es exacto.
 * El primer tramo no tiene inicio y el último no tiene fin.
 */
export function pricePeriods(): { from: Date | null; to: Date | null }[] {
    const instants = [...new Set(catalogModels().flatMap((m) => (m.pricingChanges ?? []).map((c) => Date.parse(c.from))))].sort((a, b) => a - b);
    const edges: (number | null)[] = [null, ...instants, null];
    return edges.slice(0, -1).map((from, i) => ({
        from: from == null ? null : new Date(from),
        to: edges[i + 1] == null ? null : new Date(edges[i + 1] as number),
    }));
}

/** Costo estimado en USD. null si el modelo no está en el catálogo. */
export function estimateCostUsd(modelId: string, usage: TokenUsage): number | null {
    const model = getModel(modelId);
    if (!model) return null;
    const p = pricingAt(model, usage.createdAt ?? null);
    return (
        (usage.promptTokens * p.input +
            usage.completionTokens * p.output +
            (usage.cacheCreationTokens ?? 0) * p.cacheWrite +
            (usage.cacheReadTokens ?? 0) * p.cacheRead) /
        1_000_000
    );
}

export interface GenerationRequest {
    thinking: ThinkingMode;
    effort: Effort | null;
    temperature: number | null;
    maxTokens: number;
    // Tarea sin juicio (copiar el examen): usa el razonamiento mínimo si el modelo lo acepta.
    minimalThinking?: boolean;
}

export type OpenAIReasoningEffort = "none" | Effort;
export type GeminiThinkingLevel = "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";

export interface GenerationParams {
    // Anthropic
    thinking?:
        | { type: "adaptive"; display?: "summarized" }
        | { type: "enabled"; budget_tokens: number }
        | { type: "disabled" };
    output_config?: { effort: Effort };
    temperature?: number;
    // OpenAI (API Responses)
    reasoning?: { effort?: OpenAIReasoningEffort; summary?: "auto" };
    // Google (Gemini)
    thinkingConfig?: { thinkingLevel?: GeminiThinkingLevel; includeThoughts: boolean };
    // Qué se pidió pero el modelo no acepta (queda en el registro de la ejecución).
    notes: string[];
    // Lo que efectivamente se usó.
    effective: { thinking: ThinkingMode; effort: Effort | null; temperature: number | null };
}

/**
 * Traduce la configuración pedida (razonamiento, esfuerzo, temperatura) a los
 * parámetros que acepta cada modelo. Lo que el modelo no acepta se omite y
 * queda anotado en `notes`, en vez de provocar un error 400.
 */
export function resolveGenerationParams(modelId: string, req: GenerationRequest): GenerationParams {
    const model = getModel(modelId);
    const params: GenerationParams = {
        notes: [],
        effective: { thinking: "off", effort: null, temperature: null },
    };

    if (!model) {
        // Modelo desconocido: no se envía nada opcional.
        params.notes.push(`Modelo "${modelId}" fuera del catálogo: se envía sin temperatura, razonamiento ni esfuerzo.`);
        return params;
    }

    const effort = req.effort && model.efforts.includes(req.effort) ? req.effort : null;
    if (req.effort && !effort) params.notes.push(`${model.label} no acepta el esfuerzo "${req.effort}"; se usa el del modelo.`);

    if (model.provider === "openai") resolveOpenAI(model, req, effort, params);
    else if (model.provider === "google") resolveGoogle(model, req, effort, params);
    else if (model.provider === "bedrock") resolveBedrock(model, req, params);
    else resolveAnthropic(model, req, effort, params);

    if (req.temperature != null && params.effective.temperature == null && params.effective.thinking === "off") {
        params.notes.push(
            model.provider === "google"
                ? `En ${model.label} Google recomienda no cambiar la temperatura; se omite.`
                : `${model.label} no acepta temperatura; se omite.`,
        );
    }
    return params;
}

function resolveAnthropic(model: ModelInfo, req: GenerationRequest, effort: Effort | null, params: GenerationParams): void {
    if (effort) {
        params.output_config = { effort };
        params.effective.effort = effort;
    }

    if (req.thinking === "adaptive") {
        // En los modelos "budget" (Haiku 4.5), budget_tokens debe ser >= 1024 y
        // menor que max_tokens; con un máximo muy bajo se corrige sin razonar.
        const budget = Math.floor(req.maxTokens / 2);
        if (model.thinkingStyle === "budget" && budget < 1024) {
            params.notes.push(`Con un máximo de ${req.maxTokens} tokens no alcanza para el razonamiento extendido de ${model.label}; se corrige sin él.`);
        } else {
            params.thinking =
                model.thinkingStyle === "budget"
                    ? { type: "enabled", budget_tokens: budget }
                    : model.thinkingHiddenByDefault
                      ? { type: "adaptive", display: "summarized" }
                      : { type: "adaptive" };
            params.effective.thinking = "adaptive";
            if (req.temperature != null) params.notes.push("Con razonamiento extendido no se envía temperatura.");
            return;
        }
    }

    // Razonamiento apagado.
    if (model.thinksByDefault) {
        const canDisable =
            model.canDisableThinking === true ||
            (model.canDisableThinking === "hasta-high" && !["xhigh", "max"].includes(effort ?? "high"));
        if (canDisable) {
            params.thinking = { type: "disabled" };
        } else {
            params.thinking = { type: "adaptive", display: "summarized" };
            params.effective.thinking = "adaptive";
            params.notes.push(`${model.label} no permite apagar el razonamiento con este esfuerzo; queda activado.`);
            if (req.temperature != null) params.notes.push("Con razonamiento extendido no se envía temperatura.");
            return;
        }
    }

    if (req.temperature != null && model.supportsTemperature) {
        params.temperature = req.temperature;
        params.effective.temperature = req.temperature;
    }
}

// OpenAI: el razonamiento es el esfuerzo. "Sin razonamiento" = effort "none",
// que no todos aceptan (GPT-6 Astra no): ahí se usa el mínimo, "low".
function resolveOpenAI(model: ModelInfo, req: GenerationRequest, effort: Effort | null, params: GenerationParams): void {
    if (req.thinking === "adaptive") {
        params.reasoning = { ...(effort ? { effort } : {}), summary: "auto" };
        params.effective = { thinking: "adaptive", effort, temperature: null };
    } else if (model.canDisableThinking === true) {
        params.reasoning = { effort: "none" };
        if (effort) params.notes.push(`Sin razonamiento extendido no se usa el esfuerzo "${effort}".`);
    } else {
        params.reasoning = { effort: "low", summary: "auto" };
        params.effective = { thinking: "adaptive", effort: "low", temperature: null };
        params.notes.push(`${model.label} no permite apagar el razonamiento; se usa el esfuerzo mínimo (bajo).`);
    }
    if (req.temperature != null && params.effective.thinking === "adaptive") {
        params.notes.push(`${model.label} no acepta temperatura; se omite.`);
    }
}

// Gemini 3: el razonamiento se regula por nivel y no se puede apagar. "Sin
// razonamiento" = nivel "low": Gemini 3.8 Flash rechaza "minimal" (error 400,
// verificado el 27-sep-2026), así que se usa el más bajo que aceptan todos.
function resolveGoogle(model: ModelInfo, req: GenerationRequest, effort: Effort | null, params: GenerationParams): void {
    const LEVELS: Record<Effort, GeminiThinkingLevel> = { low: "LOW", medium: "MEDIUM", high: "HIGH", xhigh: "HIGH", max: "HIGH" };
    if (req.thinking === "adaptive") {
        params.thinkingConfig = { ...(effort ? { thinkingLevel: LEVELS[effort] } : {}), includeThoughts: true };
        params.effective = { thinking: "adaptive", effort, temperature: null };
    } else if (req.minimalThinking && model.minimalThinking) {
        params.thinkingConfig = { thinkingLevel: "MINIMAL", includeThoughts: false };
        params.effective = { thinking: "off", effort: null, temperature: null };
        params.notes.push("Razonamiento en nivel mínimo.");
    } else {
        params.thinkingConfig = { thinkingLevel: "LOW", includeThoughts: false };
        params.effective = { thinking: "adaptive", effort: "low", temperature: null };
        params.notes.push(`${model.label} no permite apagar el razonamiento; se usa el nivel mínimo (bajo).`);
    }
    if (req.temperature != null && params.effective.thinking === "adaptive") {
        params.notes.push(`En ${model.label} Google recomienda no cambiar la temperatura; se omite.`);
    }
}

// 06-nov-2026: Bedrock (API Converse). Converse no tiene un parámetro común de
// razonamiento ni de esfuerzo (cada familia usa additionalModelRequestFields
// distintos), así que el lab los llama siempre sin pedirlo: el modelo usa su
// comportamiento por defecto. La temperatura va en inferenceConfig.
// El esfuerzo lo descarta (y lo anota) resolveGenerationParams: efforts = [].
function resolveBedrock(model: ModelInfo, req: GenerationRequest, params: GenerationParams): void {
    if (req.thinking === "adaptive") params.notes.push(`En Bedrock la app no controla el razonamiento de ${model.label}: se usa el del modelo.`);
    if (req.temperature != null && model.supportsTemperature) {
        params.temperature = req.temperature;
        params.effective.temperature = req.temperature;
    }
}

/**
 * 06-nov-2026: error para mostrar si se le va a pasar un examen en PDF a un
 * modelo que no ve las páginas (Bedrock en modo "texto": Bedrock extrae solo el
 * texto y un escaneo no tiene). null si se puede.
 */
export function scannedExamError(modelId: string, inputKind: "image" | "document"): string | null {
    if (inputKind !== "document" || canReadScannedPdf(modelId)) return null;
    const label = modelLabel(modelId);
    return `${label} no ve las páginas de un PDF (Bedrock le pasa solo el texto, y un examen escaneado no tiene): corrige en dos pasos, sube el examen como imagen, o marca el modelo como "visual" en /admin/modelos si de verdad las ve.`;
}
