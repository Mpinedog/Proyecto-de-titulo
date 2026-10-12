import { describe, expect, it } from "vitest";
import {
    applyRowOperation,
    compareMatrices,
    formatFraction,
    formatMatrix,
    identity,
    multiply,
    parseMatrix,
    parseNumber,
    parseRowOperation,
} from "./mathTools";

const f = (v: string | number) => formatFraction(parseNumber(v));

describe("parseNumber", () => {
    it("lee enteros, fracciones y decimales como fracción exacta", () => {
        expect(f("3")).toBe("3");
        expect(f(-2)).toBe("-2");
        expect(f("+1")).toBe("1");
        expect(f("6/4")).toBe("3/2");
        expect(f("-1/2")).toBe("-1/2");
        expect(f("1/-2")).toBe("-1/2");
        expect(f("0.5")).toBe("1/2");
        expect(f("1,5")).toBe("3/2");
        expect(f("-0.25")).toBe("-1/4");
        expect(f(0.1)).toBe("1/10");
    });

    it("lee la notación de una transcripción (LaTeX, signo menos tipográfico, paréntesis)", () => {
        expect(f("\\frac{3}{2}")).toBe("3/2");
        expect(f("-\\frac{1}{2}")).toBe("-1/2");
        expect(f("−3")).toBe("-3");
        expect(f("(3/2)")).toBe("3/2");
        expect(f(" 5 / 2 ")).toBe("5/2");
    });

    it("rechaza parámetros y expresiones con un mensaje claro", () => {
        expect(() => parseNumber("a-1")).toThrow(/no es un número/);
        expect(() => parseNumber("k+2")).toThrow(/parámetros/);
        expect(() => parseNumber("")).toThrow();
        expect(() => parseNumber("1/0")).toThrow(/cero/);
    });
});

describe("parseMatrix", () => {
    it("exige una matriz rectangular y dice qué elemento está mal", () => {
        expect(formatMatrix(parseMatrix([["1", "1/2"], [0.5, "-2"]]))).toEqual([["1", "1/2"], ["1/2", "-2"]]);
        expect(() => parseMatrix([["1", "2"], ["3"]])).toThrow(/rectangular/);
        expect(() => parseMatrix([["1", "a"]])).toThrow(/Elemento \(1, 2\)/);
        expect(() => parseMatrix([])).toThrow(/no vacía/);
        expect(() => parseMatrix("no")).toThrow();
    });
});

// Prueba 1 de Álgebra Lineal (2026-10), pregunta P1.b.ii: inversa de A con a = -1.
const A = [["1", "3", "5"], ["2", "4", "8"], ["1", "-1", "-1"]];
const INVERSA_PAUTA = [["1", "-1/2", "1"], ["5/2", "-3/2", "1/2"], ["-3/2", "1", "-1/2"]];
// Resultados reales de dos alumnos (casos A1 y A8 del benchmark), ambos incorrectos:
// la IA los dio por "resultado correcto" en al menos una corrida.
const INVERSA_A1 = [["10", "-5", "1"], ["7/2", "-1/2", "-3/2"], ["-3/2", "+1", "-1/2"]];
const INVERSA_A8 = [["1", "3/2", "1"], ["5/2", "-1/2", "1/2"], ["-3/2", "0", "-1/2"]];

describe("compareMatrices", () => {
    it("reconoce dos matrices iguales aunque estén escritas distinto", () => {
        const c = compareMatrices(parseMatrix([["0.5", "\\frac{3}{2}"], ["2/2", "−1"]]), parseMatrix([["1/2", "1,5"], ["1", "-1"]]));
        expect(c.iguales).toBe(true);
        expect(c.elementosIguales).toBe(4);
        expect(c.diferencias).toEqual([]);
    });

    it("caso A1: solo la tercera fila completa coincide con la pauta", () => {
        const c = compareMatrices(parseMatrix(INVERSA_A1), parseMatrix(INVERSA_PAUTA));
        expect(c.iguales).toBe(false);
        expect(c.filasIguales).toEqual([3]);
        // Además de la fila 3 coincide el elemento (1, 3): 4 de 9.
        expect(c.elementosIguales).toBe(4);
        expect(c.diferencias).toHaveLength(5);
        expect(c.diferencias[0]).toEqual({ fila: 1, columna: 1, a: "10", b: "1" });
    });

    it("caso A8: la columna central está mal, las otras dos coinciden", () => {
        const c = compareMatrices(parseMatrix(INVERSA_A8), parseMatrix(INVERSA_PAUTA));
        expect(c.iguales).toBe(false);
        expect(c.columnasIguales).toEqual([1, 3]);
        expect(c.diferencias.map((d) => [d.fila, d.columna, d.a, d.b])).toEqual([
            [1, 2, "3/2", "-1/2"],
            [2, 2, "-1/2", "-3/2"],
            [3, 2, "0", "1"],
        ]);
    });

    it("informa dimensiones distintas sin fallar", () => {
        const c = compareMatrices(parseMatrix([["1", "2"]]), parseMatrix([["1"], ["2"]]));
        expect(c).toMatchObject({ iguales: false, mismaDimension: false, dimensionA: "1x2", dimensionB: "2x1" });
    });
});

describe("multiply", () => {
    it("la inversa de la pauta por A da la identidad; las de los alumnos no", () => {
        const a = parseMatrix(A);
        expect(compareMatrices(multiply(a, parseMatrix(INVERSA_PAUTA)), identity(3)).iguales).toBe(true);
        expect(compareMatrices(multiply(a, parseMatrix(INVERSA_A1)), identity(3)).iguales).toBe(false);
        expect(compareMatrices(multiply(a, parseMatrix(INVERSA_A8)), identity(3)).iguales).toBe(false);
    });

    it("factorización LU de la pauta (P2.a.i): L por U da A", () => {
        const L = parseMatrix([["1", "0", "0"], ["1", "1", "0"], ["1", "2", "1"]]);
        const U = parseMatrix([["1", "1", "1"], ["0", "1", "2"], ["0", "0", "1"]]);
        expect(formatMatrix(multiply(L, U))).toEqual([["1", "1", "1"], ["1", "2", "3"], ["1", "3", "6"]]);
    });

    it("rechaza dimensiones incompatibles", () => {
        expect(() => multiply(parseMatrix([["1", "2"]]), parseMatrix([["1", "2"]]))).toThrow(/No se pueden multiplicar/);
    });
});

describe("operaciones entre filas", () => {
    it("interpreta las formas en que las anotan los alumnos", () => {
        expect(parseRowOperation("F2 = F2 - 2F1")).toMatchObject({ kind: "assign", target: 2 });
        expect(parseRowOperation("F1 <-> F3")).toEqual({ kind: "swap", a: 1, b: 3 });
        expect(parseRowOperation("F_1 \\leftrightarrow F_3")).toEqual({ kind: "swap", a: 1, b: 3 });
        const m = parseMatrix([["2", "4"], ["1", "1"]]);
        const apply = (op: string) => formatMatrix(applyRowOperation(m, parseRowOperation(op)));
        expect(apply("F2 = F2 - 2F1")).toEqual([["2", "4"], ["-3", "-7"]]);
        expect(apply("F_2 = F_2 - 2F_1")).toEqual([["2", "4"], ["-3", "-7"]]);
        expect(apply("F2 -> F2 − 2 F1")).toEqual([["2", "4"], ["-3", "-7"]]);
        expect(apply("R2 = R2 - 2R1")).toEqual([["2", "4"], ["-3", "-7"]]);
        expect(apply("F1 = 1/2 F1")).toEqual([["1", "2"], ["1", "1"]]);
        expect(apply("F1 = F1 / 2")).toEqual([["1", "2"], ["1", "1"]]);
        expect(apply("F1 = F1 · (-1/2)")).toEqual([["-1", "-2"], ["1", "1"]]);
        expect(apply("F_1 = F_1 + \\frac{5}{2}F_2")).toEqual([["9/2", "13/2"], ["1", "1"]]);
        expect(apply("F1 <-> F2")).toEqual([["1", "1"], ["2", "4"]]);
    });

    it("reproduce el escalonamiento de la pauta para la inversa (P1.b, a = -1)", () => {
        let m = parseMatrix([
            ["1", "3", "5", "1", "0", "0"],
            ["2", "4", "8", "0", "1", "0"],
            ["1", "-1", "-1", "0", "0", "1"],
        ]);
        // Las operaciones de un mismo paso se aplican una tras otra.
        for (const op of ["F2 = F2 - 2F1", "F3 = F3 - F1", "F3 = F3 - 2F2", "F2 = F2 - F3", "F1 = F1 + 5/2 F3", "F1 = F1 + 3/2 F2", "F2 = -1/2 F2", "F3 = -1/2 F3"]) {
            m = applyRowOperation(m, parseRowOperation(op));
        }
        expect(formatMatrix(m)).toEqual([
            ["1", "0", "0", "1", "-1/2", "1"],
            ["0", "1", "0", "5/2", "-3/2", "1/2"],
            ["0", "0", "1", "-3/2", "1", "-1/2"],
        ]);
    });

    it("rechaza operaciones que no entiende y filas que no existen", () => {
        expect(() => parseRowOperation("F2 = F2 - aF1")).toThrow(/No entiendo la operación/);
        expect(() => parseRowOperation("sumar filas")).toThrow(/No entiendo la operación/);
        expect(() => applyRowOperation(parseMatrix([["1"]]), parseRowOperation("F2 = F2 - F1"))).toThrow(/F2 no existe/);
    });
});
