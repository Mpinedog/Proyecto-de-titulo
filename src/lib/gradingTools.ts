// 11-oct-2026: herramientas que el modelo corrector puede llamar para
// comprobar hechos en vez de estimarlos (ver toolLoop.ts). Devuelven datos
// verificados; el puntaje lo sigue decidiendo el modelo con la pauta.
//
// Estado: experimental. Todavía no las usa el flujo de corrección de la app
// (gradingService.ts); se construyeron para medir en el benchmark si reducen
// los "resultado correcto" falsos. Pensadas para la corrección en dos pasos
// (transcribir y luego puntuar): necesitan los números como texto.
//
// Las descripciones están en español porque las lee el modelo, igual que los
// prompts. El esquema de parámetros es JSON Schema estándar, que aceptan los
// tres proveedores.
import {
    applyRowOperation,
    compareMatrices,
    formatMatrix,
    identity,
    multiply,
    parseMatrix,
    parseRowOperation,
    type Matrix,
} from "@/lib/mathTools";

export interface GradingTool {
    name: string;
    description: string;
    parameters: Record<string, unknown>; // JSON Schema
}

const MATRIX_SCHEMA = {
    type: "array",
    description: 'Matriz como lista de filas. Cada elemento es un número escrito como texto: "3", "-1/2", "0.5". Sin parámetros ni letras.',
    items: { type: "array", items: { type: "string" } },
};

export const GRADING_TOOLS: GradingTool[] = [
    {
        name: "comparar_matrices",
        description:
            "Compara dos matrices numéricas elemento por elemento con fracciones exactas. Úsala SIEMPRE antes de afirmar que un resultado del alumno (una inversa, una matriz escalonada, L, U, un vector solución) coincide con el de la pauta. Devuelve si son iguales y, si no, qué elementos, filas y columnas difieren.",
        parameters: {
            type: "object",
            properties: {
                alumno: { ...MATRIX_SCHEMA, description: `Resultado del alumno. ${MATRIX_SCHEMA.description}` },
                pauta: { ...MATRIX_SCHEMA, description: `Resultado esperado según la pauta. ${MATRIX_SCHEMA.description}` },
            },
            required: ["alumno", "pauta"],
        },
    },
    {
        name: "verificar_producto",
        description:
            'Multiplica dos o más matrices numéricas en el orden dado y compara el producto con el resultado esperado. Sirve para comprobar una inversa (A por la inversa del alumno debe dar la identidad: usa esperado = "identidad") o una factorización (L por U debe dar A). Devuelve el producto exacto y las diferencias.',
        parameters: {
            type: "object",
            properties: {
                factores: { type: "array", description: "Matrices a multiplicar, en orden.", items: MATRIX_SCHEMA, minItems: 2 },
                esperado: {
                    description: 'Matriz con que se compara el producto, o el texto "identidad".',
                    anyOf: [{ type: "string", enum: ["identidad"] }, MATRIX_SCHEMA],
                },
            },
            required: ["factores", "esperado"],
        },
    },
    {
        name: "aplicar_operaciones_fila",
        description:
            'Aplica, en orden, operaciones elementales entre filas a una matriz numérica y devuelve la matriz después de cada paso. Sirve para revisar el escalonamiento del alumno paso a paso y ubicar la primera operación donde su matriz deja de coincidir (para descontar el error una sola vez). Formato de cada operación: "F2 = F2 - 2F1", "F1 = F1 + 5/2 F3", "F2 = -1/2 F2", "F1 <-> F3". Varias operaciones de un mismo paso del alumno se pasan como elementos separados.',
        parameters: {
            type: "object",
            properties: {
                matriz: MATRIX_SCHEMA,
                operaciones: { type: "array", items: { type: "string" }, minItems: 1, description: "Operaciones entre filas, en el orden en que se aplican." },
            },
            required: ["matriz", "operaciones"],
        },
    },
];

function field(args: unknown, key: string): unknown {
    if (!args || typeof args !== "object") throw new Error("Los argumentos deben ser un objeto.");
    const value = (args as Record<string, unknown>)[key];
    if (value === undefined || value === null) throw new Error(`Falta el argumento "${key}".`);
    return value;
}

function compararMatrices(args: unknown) {
    const alumno = parseMatrix(field(args, "alumno"), "matriz del alumno");
    const pauta = parseMatrix(field(args, "pauta"), "matriz de la pauta");
    const c = compareMatrices(alumno, pauta);
    return {
        iguales: c.iguales,
        ...(c.mismaDimension
            ? {
                  elementos_iguales: `${c.elementosIguales} de ${c.elementosTotales}`,
                  diferencias: c.diferencias.map((d) => ({ fila: d.fila, columna: d.columna, alumno: d.a, pauta: d.b })),
                  filas_iguales: c.filasIguales,
                  columnas_iguales: c.columnasIguales,
              }
            : { motivo: `Dimensiones distintas: alumno ${c.dimensionA}, pauta ${c.dimensionB}.` }),
    };
}

function verificarProducto(args: unknown) {
    const raw = field(args, "factores");
    if (!Array.isArray(raw) || raw.length < 2) throw new Error('"factores" debe traer al menos dos matrices.');
    const factores = raw.map((m, i) => parseMatrix(m, `matriz ${i + 1}`));
    const producto = factores.slice(1).reduce<Matrix>((acc, m) => multiply(acc, m), factores[0]);
    const esperadoRaw = field(args, "esperado");
    let esperado: Matrix;
    if (typeof esperadoRaw === "string") {
        if (esperadoRaw.trim().toLowerCase() !== "identidad") throw new Error('"esperado" debe ser una matriz o el texto "identidad".');
        if (producto.length !== producto[0].length) {
            return { coincide: false, producto: formatMatrix(producto), motivo: "El producto no es cuadrado, no puede ser la identidad." };
        }
        esperado = identity(producto.length);
    } else {
        esperado = parseMatrix(esperadoRaw, "matriz esperada");
    }
    const c = compareMatrices(producto, esperado);
    return {
        coincide: c.iguales,
        producto: formatMatrix(producto),
        ...(c.mismaDimension
            ? { diferencias: c.diferencias.map((d) => ({ fila: d.fila, columna: d.columna, producto: d.a, esperado: d.b })) }
            : { motivo: `Dimensiones distintas: producto ${c.dimensionA}, esperado ${c.dimensionB}.` }),
    };
}

function aplicarOperacionesFila(args: unknown) {
    let matriz = parseMatrix(field(args, "matriz"));
    const ops = field(args, "operaciones");
    if (!Array.isArray(ops) || ops.length === 0) throw new Error('"operaciones" debe ser una lista no vacía.');
    const pasos = ops.map((op, i) => {
        if (typeof op !== "string") throw new Error(`La operación ${i + 1} debe ser texto.`);
        matriz = applyRowOperation(matriz, parseRowOperation(op));
        return { operacion: op, matriz: formatMatrix(matriz) };
    });
    return { matriz_final: formatMatrix(matriz), pasos };
}

const HANDLERS: Record<string, (args: unknown) => unknown> = {
    comparar_matrices: compararMatrices,
    verificar_producto: verificarProducto,
    aplicar_operaciones_fila: aplicarOperacionesFila,
};

/**
 * Ejecuta una herramienta. Nunca lanza: un argumento inválido o una matriz con
 * parámetros vuelve como { error } para que el modelo lo lea y siga (corrija
 * la llamada o razone esa parte sin la herramienta).
 */
export function runGradingTool(name: string, args: unknown): Record<string, unknown> {
    const handler = HANDLERS[name];
    if (!handler) return { error: `La herramienta "${name}" no existe. Disponibles: ${Object.keys(HANDLERS).join(", ")}.` };
    try {
        return handler(args) as Record<string, unknown>;
    } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
    }
}
