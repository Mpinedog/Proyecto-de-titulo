import { describe, expect, it, vi } from "vitest";
import { runGradingTool } from "./gradingTools";
import { runToolLoop, type ModelTurn, type ToolResult, type ToolSession } from "./toolLoop";

// Modelo simulado: devuelve los turnos de un guion y anota lo que recibió.
function scripted(turns: ModelTurn[]) {
    const received: Array<ToolResult[] | null> = [];
    let i = 0;
    const session: ToolSession = {
        async next(results) {
            received.push(results);
            if (i >= turns.length) throw new Error("el guion se quedó sin turnos");
            return turns[i++];
        },
    };
    return { session, received };
}

const usage = (p: number, c: number) => ({ promptTokens: p, completionTokens: c });
const A = [["1", "3", "5"], ["2", "4", "8"], ["1", "-1", "-1"]];
const INVERSA_PAUTA = [["1", "-1/2", "1"], ["5/2", "-3/2", "1/2"], ["-3/2", "1", "-1/2"]];
const INVERSA_A8 = [["1", "3/2", "1"], ["5/2", "-1/2", "1/2"], ["-3/2", "0", "-1/2"]];

describe("runToolLoop", () => {
    it("un turno cortado o rechazado termina el ciclo aunque pida herramientas", async () => {
        const { session } = scripted([
            { text: "", toolCalls: [{ name: "comparar_matrices", args: { alumno: A, pauta: A } }], usage: usage(100, 20), finish: "truncado" },
        ]);
        const out = await runToolLoop({ session, runTool: runGradingTool });
        expect(out).toMatchObject({ finish: "truncado", turns: 1, toolCallCount: 0, stoppedBy: "respuesta" });
    });

    it("sin llamadas a herramientas termina en un turno", async () => {
        const { session, received } = scripted([{ text: '{"puntaje_total": 3}', toolCalls: [], usage: usage(100, 20) }]);
        const out = await runToolLoop({ session, runTool: runGradingTool });
        expect(out).toMatchObject({ text: '{"puntaje_total": 3}', turns: 1, toolCallCount: 0, steps: [], stoppedBy: "respuesta", usage: usage(100, 20) });
        expect(received).toEqual([null]);
    });

    it("ejecuta las herramientas pedidas y le devuelve el resultado al modelo (caso A8)", async () => {
        const { session, received } = scripted([
            { text: "", toolCalls: [{ id: "c1", name: "comparar_matrices", args: { alumno: INVERSA_A8, pauta: INVERSA_PAUTA } }], usage: usage(1000, 50) },
            { text: "", toolCalls: [{ id: "c2", name: "verificar_producto", args: { factores: [A, INVERSA_A8], esperado: "identidad" } }], usage: usage(1100, 40) },
            { text: "La inversa del alumno difiere de la pauta en la columna 2.", toolCalls: [], usage: usage(1200, 60) },
        ]);
        const out = await runToolLoop({ session, runTool: runGradingTool });

        expect(out.stoppedBy).toBe("respuesta");
        expect(out.turns).toBe(3);
        expect(out.toolCallCount).toBe(2);
        expect(out.usage).toEqual(usage(3300, 150));
        expect(out.text).toContain("columna 2");
        // El modelo recibió el resultado real de cada herramienta, enlazado a su llamada.
        expect(received[1]?.[0].call.id).toBe("c1");
        expect(received[1]?.[0].result).toMatchObject({ iguales: false, columnas_iguales: [1, 3] });
        expect(received[2]?.[0].result).toMatchObject({ coincide: false });
        expect(out.steps.map((s) => s.calls.map((c) => c.name))).toEqual([["comparar_matrices"], ["verificar_producto"]]);
    });

    it("varias llamadas en un mismo turno se ejecutan en orden", async () => {
        const { session, received } = scripted([
            {
                text: "",
                toolCalls: [
                    { name: "comparar_matrices", args: { alumno: INVERSA_PAUTA, pauta: INVERSA_PAUTA } },
                    { name: "no_existe", args: {} },
                ],
                usage: usage(10, 1),
            },
            { text: "listo", toolCalls: [], usage: usage(10, 1) },
        ]);
        const out = await runToolLoop({ session, runTool: runGradingTool });
        expect(out.toolCallCount).toBe(2);
        expect(received[1]?.map((r) => r.result.iguales ?? r.result.error)).toEqual([true, expect.stringMatching(/no existe/)]);
    });

    it("una herramienta que lanza no corta la corrección: el modelo ve el error", async () => {
        const { session, received } = scripted([
            { text: "", toolCalls: [{ name: "x", args: {} }], usage: usage(1, 1) },
            { text: "sigo sin la herramienta", toolCalls: [], usage: usage(1, 1) },
        ]);
        const out = await runToolLoop({ session, runTool: () => { throw new Error("se cayó"); } });
        expect(received[1]?.[0].result).toEqual({ error: "se cayó" });
        expect(out.text).toBe("sigo sin la herramienta");
    });

    it("corta al llegar al tope de pasos y no ejecuta más herramientas", async () => {
        const again: ModelTurn = { text: "", toolCalls: [{ name: "comparar_matrices", args: { alumno: [["1"]], pauta: [["1"]] } }], usage: usage(5, 5) };
        const { session } = scripted([again, again, again, again]);
        const runTool = vi.fn(runGradingTool);
        const out = await runToolLoop({ session, runTool, maxSteps: 2 });
        expect(out.stoppedBy).toBe("max_pasos");
        expect(out.steps).toHaveLength(2);
        expect(runTool).toHaveBeenCalledTimes(2);
        expect(out.turns).toBe(3); // el tercer turno pidió otra herramienta y se cortó ahí
        expect(out.usage).toEqual(usage(15, 15));
    });

    it("acepta herramientas asíncronas", async () => {
        const { session, received } = scripted([
            { text: "", toolCalls: [{ name: "lenta", args: { n: 2 } }], usage: usage(1, 1) },
            { text: "ok", toolCalls: [], usage: usage(1, 1) },
        ]);
        await runToolLoop({ session, runTool: async (_name, args) => ({ doble: (args as { n: number }).n * 2 }) });
        expect(received[1]?.[0].result).toEqual({ doble: 4 });
    });
});
