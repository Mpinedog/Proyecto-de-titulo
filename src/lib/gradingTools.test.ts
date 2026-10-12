import { describe, expect, it } from "vitest";
import { GRADING_TOOLS, runGradingTool } from "./gradingTools";

const A = [["1", "3", "5"], ["2", "4", "8"], ["1", "-1", "-1"]];
const INVERSA_PAUTA = [["1", "-1/2", "1"], ["5/2", "-3/2", "1/2"], ["-3/2", "1", "-1/2"]];
const INVERSA_A8 = [["1", "3/2", "1"], ["5/2", "-1/2", "1/2"], ["-3/2", "0", "-1/2"]];

describe("herramientas de corrección", () => {
    it("cada herramienta declarada tiene nombre, descripción y esquema, y se puede ejecutar", () => {
        expect(GRADING_TOOLS.map((t) => t.name)).toEqual(["comparar_matrices", "verificar_producto", "aplicar_operaciones_fila"]);
        for (const tool of GRADING_TOOLS) {
            expect(tool.description.length).toBeGreaterThan(40);
            expect(tool.parameters).toMatchObject({ type: "object" });
            // Ejecutable: sin argumentos devuelve un error legible, no "no existe".
            expect(String(runGradingTool(tool.name, {}).error)).toMatch(/Falta el argumento/);
        }
    });

    it("comparar_matrices: el resultado del alumno A8 no es el de la pauta", () => {
        const out = runGradingTool("comparar_matrices", { alumno: INVERSA_A8, pauta: INVERSA_PAUTA });
        expect(out.iguales).toBe(false);
        expect(out.elementos_iguales).toBe("6 de 9");
        expect(out.columnas_iguales).toEqual([1, 3]);
        expect(out.diferencias).toContainEqual({ fila: 3, columna: 2, alumno: "0", pauta: "1" });
        expect(runGradingTool("comparar_matrices", { alumno: INVERSA_PAUTA, pauta: INVERSA_PAUTA })).toMatchObject({ iguales: true, diferencias: [] });
    });

    it("verificar_producto: comprueba una inversa contra la identidad", () => {
        expect(runGradingTool("verificar_producto", { factores: [A, INVERSA_PAUTA], esperado: "identidad" })).toMatchObject({ coincide: true, diferencias: [] });
        const mal = runGradingTool("verificar_producto", { factores: [A, INVERSA_A8], esperado: "identidad" });
        expect(mal.coincide).toBe(false);
        expect((mal.diferencias as unknown[]).length).toBeGreaterThan(0);
        expect(mal.producto).toHaveLength(3);
    });

    it("verificar_producto: comprueba una factorización LU contra A", () => {
        const L = [["1", "0", "0"], ["1", "1", "0"], ["1", "2", "1"]];
        const U = [["1", "1", "1"], ["0", "1", "2"], ["0", "0", "1"]];
        expect(runGradingTool("verificar_producto", { factores: [L, U], esperado: [["1", "1", "1"], ["1", "2", "3"], ["1", "3", "6"]] })).toMatchObject({ coincide: true });
    });

    it("aplicar_operaciones_fila: devuelve la matriz después de cada paso", () => {
        const out = runGradingTool("aplicar_operaciones_fila", { matriz: [["1", "1", "1"], ["1", "2", "3"], ["1", "3", "6"]], operaciones: ["F2 = F2 - F1", "F3 = F3 - F1", "F3 = F3 - 2F2"] });
        expect(out.matriz_final).toEqual([["1", "1", "1"], ["0", "1", "2"], ["0", "0", "1"]]);
        expect((out.pasos as Array<{ operacion: string }>).map((p) => p.operacion)).toEqual(["F2 = F2 - F1", "F3 = F3 - F1", "F3 = F3 - 2F2"]);
    });

    it("nunca lanza: los errores vuelven como { error } para que el modelo los lea", () => {
        expect(runGradingTool("no_existe", {}).error).toMatch(/no existe/);
        expect(runGradingTool("comparar_matrices", null).error).toMatch(/objeto/);
        // Una matriz con parámetro: la herramienta no sirve y lo dice.
        expect(String(runGradingTool("comparar_matrices", { alumno: [["a-1"]], pauta: [["0"]] }).error)).toMatch(/no es un número/);
        expect(String(runGradingTool("verificar_producto", { factores: [A], esperado: "identidad" }).error)).toMatch(/al menos dos/);
        expect(String(runGradingTool("verificar_producto", { factores: [A, A], esperado: "otra" }).error)).toMatch(/identidad/);
        expect(String(runGradingTool("aplicar_operaciones_fila", { matriz: A, operaciones: ["F9 = F9 - F1"] }).error)).toMatch(/F9 no existe/);
    });
});
