import { describe, expect, it } from "vitest";
import {
    compareTexts,
    expectedHits,
    extractNumbers,
    lineDiff,
    pairwiseAgreement,
    sequenceSimilarity,
    textStats,
    unstableNumbers,
} from "./transcriptionStats";

describe("extractNumbers", () => {
    it("normaliza fracciones, signos y decimales con coma", () => {
        expect(extractNumbers("x = \\frac{-3}{2}, y = − 1 / 4, z = 0,5")).toEqual(["-3/2", "-1/4", "0.5"]);
    });
});

describe("textStats", () => {
    it("cuenta páginas, marcas y filas de matriz", () => {
        const t = [
            "=== Página 1 ===",
            "[encabezado omitido]",
            "P1 a) [1 2 | 3]",
            "[1 2 | 3]",
            "F2 = F2 - 2F1 [dudoso]",
            "[tachado] [ilegible]",
            "RESULTADO FINAL: x = 3/2",
            "=== Página 2 ===",
        ].join("\n");
        const s = textStats(t);
        expect(s.pages).toBe(2);
        expect(s.matrixRows).toBe(1);
        expect(s.dudoso).toBe(1);
        expect(s.ilegible).toBe(1);
        expect(s.tachado).toBe(1);
        expect(s.resultadoFinal).toBe(1);
        expect(s.encabezadoOmitido).toBe(1);
    });
});

describe("similitud", () => {
    it("vale 1 con textos iguales salvo espacios y notación", () => {
        expect(compareTexts("x = 3 / 2\n\ny=1", "x=3/2\ny = 1")).toEqual({ numbers: 1, lines: 1 });
    });
    it("baja cuando cambia un número", () => {
        expect(sequenceSimilarity(["1", "2", "3", "4"], ["1", "2", "5", "4"])).toBeCloseTo(0.75);
    });
    it("promedia los pares y es null con una sola corrida", () => {
        expect(pairwiseAgreement(["1 2"])).toBeNull();
        expect(pairwiseAgreement(["1 2", "1 2", "1 3"])!.numbers).toBeCloseTo((1 + 0.5 + 0.5) / 3);
    });
});

describe("unstableNumbers", () => {
    it("lista los números que cambian entre corridas", () => {
        expect(unstableNumbers(["x=1/4 y=2", "x=3/4 y=2", "x=1/4 y=2"])).toEqual([
            { value: "1/4", perRun: [1, 0, 1] },
            { value: "3/4", perRun: [0, 1, 0] },
        ]);
    });
});

describe("expectedHits", () => {
    it("encuentra los valores sin depender de espacios", () => {
        expect(expectedHits("RESULTADO FINAL: x = - 3/2\n[1 0 -1]", ["x=-3/2", "[1 0 -1]", "y = 4", ""])).toEqual([
            { value: "x=-3/2", found: true },
            { value: "[1 0 -1]", found: true },
            { value: "y = 4", found: false },
        ]);
    });
});

describe("lineDiff", () => {
    it("marca líneas agregadas y quitadas", () => {
        expect(lineDiff("a\nb\nc", "a\nx\nc")).toEqual([
            { kind: "same", text: "a" },
            { kind: "removed", text: "b" },
            { kind: "added", text: "x" },
            { kind: "same", text: "c" },
        ]);
    });
});
