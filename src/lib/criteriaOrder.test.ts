import { describe, expect, it } from "vitest";
import { compareCriteriaNames, criteriaSortKey, romanToNumber, sortCriteria } from "./criteriaOrder";

describe("romanToNumber", () => {
    it("lee romanos de I a XXXIX", () => {
        expect(romanToNumber("I")).toBe(1);
        expect(romanToNumber("II")).toBe(2);
        expect(romanToNumber("III")).toBe(3);
        expect(romanToNumber("IV")).toBe(4);
        expect(romanToNumber("IX")).toBe(9);
        expect(romanToNumber("XIV")).toBe(14);
    });
    it("rechaza lo que no es un romano válido", () => {
        expect(romanToNumber("")).toBeNull();
        expect(romanToNumber("IIII")).toBeNull();
        expect(romanToNumber("VX")).toBeNull();
    });
});

describe("criteriaSortKey", () => {
    it("cambia el prefijo romano por su número", () => {
        expect(criteriaSortKey("Parte I - Pregunta 5")).toBe("1 - Pregunta 5");
        expect(criteriaSortKey("II.A (a)")).toBe("2.A (a)");
        expect(criteriaSortKey("III.B (d)")).toBe("3.B (d)");
        expect(criteriaSortKey("parte IV: ensayo")).toBe("4: ensayo");
    });
    it("no toca nombres que solo empiezan con esas letras", () => {
        expect(criteriaSortKey("Vida media")).toBe("Vida media");
        expect(criteriaSortKey("V/F 1")).toBe("V/F 1");
        expect(criteriaSortKey("Interpretación")).toBe("Interpretación");
        expect(criteriaSortKey("iI.a")).toBe("iI.a");
        expect(criteriaSortKey("P1.a.i")).toBe("P1.a.i");
    });
});

describe("sortCriteria", () => {
    it("deja el examen de Organización Industrial en el orden de la pauta", () => {
        // Orden en que el Grader recibió las preguntas el 03-dic-2026 (resumido).
        const received = [
            "Parte I - Pregunta 5", "Parte I - Pregunta 9", "II.A (a)", "II.C (d)", "III.A (b)",
            "Parte I - Pregunta 4", "III.A (c)", "III.D (b)", "Parte I - Pregunta 1",
            "Parte I - Pregunta 10", "Parte I - Pregunta 2", "II.B (a)",
        ].map((name) => ({ name }));
        expect(sortCriteria(received).map((c) => c.name)).toEqual([
            "Parte I - Pregunta 1", "Parte I - Pregunta 2", "Parte I - Pregunta 4", "Parte I - Pregunta 5",
            "Parte I - Pregunta 9", "Parte I - Pregunta 10", "II.A (a)", "II.B (a)", "II.C (d)",
            "III.A (b)", "III.A (c)", "III.D (b)",
        ]);
    });
    it("compara los números como números", () => {
        const names = ["P10", "P2", "P1.b", "P1.a.ii", "P1.a.i"].map((name) => ({ name }));
        expect(sortCriteria(names).map((c) => c.name)).toEqual(["P1.a.i", "P1.a.ii", "P1.b", "P2", "P10"]);
    });
    it("no modifica la lista original", () => {
        const list = [{ name: "B" }, { name: "A" }];
        sortCriteria(list);
        expect(list.map((c) => c.name)).toEqual(["B", "A"]);
    });
    it("da un orden total aunque solo cambien mayúsculas", () => {
        expect(compareCriteriaNames("pregunta 1", "Pregunta 1")).not.toBe(0);
        expect(compareCriteriaNames("Pregunta 1", "Pregunta 1")).toBe(0);
    });
});
