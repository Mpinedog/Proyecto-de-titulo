// 11-oct-2026: ciclo agéntico de herramientas, independiente del proveedor.
//
// Una corrección normal es una sola llamada al modelo (llmRun.ts). Con
// herramientas pasa a ser un ciclo: el modelo responde con texto o pide una o
// más funciones; la app las ejecuta y le devuelve los resultados; se repite
// hasta que el modelo entrega su respuesta final o se llega al tope de pasos.
//
// El ciclo no sabe de Gemini, Claude ni OpenAI: habla con una `ToolSession`,
// que es el adaptador de cada proveedor (ver toolLoopGemini.ts). Así se puede
// probar con un modelo simulado, sin gastar (toolLoop.test.ts).
//
// 18-oct-2026: conectado a runLlm() (llmRun.ts, input.tools): el ciclo completo
// queda como una ejecución en EvaluationTrace, con cada llamada a herramienta
// en toolCalls. Lo usa el Grader cuando la política de la asignatura lo pide.

export interface ToolCall {
    id?: string; // identificador de la llamada, si el proveedor lo entrega
    name: string;
    args: unknown;
}

export interface ToolResult {
    call: ToolCall;
    result: Record<string, unknown>;
}

export interface TokenUsageDelta {
    promptTokens: number;
    completionTokens: number;
}

/** Lo que devolvió el modelo en un turno: texto, llamadas a herramientas, o ambos. */
export interface ModelTurn {
    text: string;
    toolCalls: ToolCall[];
    usage: TokenUsageDelta;
    // Cómo terminó el turno, si el adaptador lo sabe (por defecto "ok").
    finish?: "ok" | "truncado" | "rechazado";
}

/**
 * Conversación con un proveedor. `next(null)` envía el mensaje inicial;
 * `next(results)` envía los resultados de las herramientas del turno anterior.
 * El adaptador guarda el historial (y lo que el proveedor exija conservar).
 */
export interface ToolSession {
    next(results: ToolResult[] | null): Promise<ModelTurn>;
}

export interface ToolLoopStep {
    calls: ToolCall[];
    results: ToolResult[];
}

export interface ToolLoopResult {
    text: string; // respuesta final del modelo
    steps: ToolLoopStep[]; // un elemento por turno en que el modelo pidió herramientas
    toolCallCount: number;
    turns: number; // llamadas al modelo
    usage: TokenUsageDelta; // suma de todos los turnos
    // "respuesta": el modelo terminó solo. "max_pasos": se cortó por el tope.
    stoppedBy: "respuesta" | "max_pasos";
    // Cómo terminó el último turno del modelo.
    finish: "ok" | "truncado" | "rechazado";
}

export interface ToolLoopOptions {
    session: ToolSession;
    runTool: (name: string, args: unknown) => Record<string, unknown> | Promise<Record<string, unknown>>;
    // Tope de turnos con herramientas (protege contra ciclos y contra el gasto).
    maxSteps?: number;
}

export const DEFAULT_MAX_TOOL_STEPS = 8;

export async function runToolLoop(options: ToolLoopOptions): Promise<ToolLoopResult> {
    const maxSteps = options.maxSteps ?? DEFAULT_MAX_TOOL_STEPS;
    const steps: ToolLoopStep[] = [];
    const usage: TokenUsageDelta = { promptTokens: 0, completionTokens: 0 };
    let turns = 0;

    let turn = await options.session.next(null);
    for (;;) {
        turns++;
        usage.promptTokens += turn.usage.promptTokens;
        usage.completionTokens += turn.usage.completionTokens;
        const finish = turn.finish ?? "ok";
        if (turn.toolCalls.length === 0 || finish !== "ok") {
            return { text: turn.text, steps, toolCallCount: count(steps), turns, usage, stoppedBy: "respuesta", finish };
        }
        if (steps.length >= maxSteps) {
            // El modelo sigue pidiendo herramientas: se corta y se devuelve lo
            // último que dijo (puede venir vacío; quien llama decide qué hacer).
            return { text: turn.text, steps, toolCallCount: count(steps), turns, usage, stoppedBy: "max_pasos", finish };
        }
        const results: ToolResult[] = [];
        for (const call of turn.toolCalls) {
            let result: Record<string, unknown>;
            try {
                result = await options.runTool(call.name, call.args);
            } catch (e) {
                // Una herramienta que falla no corta la corrección: el modelo ve el error.
                result = { error: e instanceof Error ? e.message : String(e) };
            }
            results.push({ call, result });
        }
        steps.push({ calls: turn.toolCalls, results });
        turn = await options.session.next(results);
    }
}

function count(steps: ToolLoopStep[]): number {
    return steps.reduce((sum, s) => sum + s.calls.length, 0);
}
