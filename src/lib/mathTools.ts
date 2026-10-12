// 11-oct-2026: aritmética exacta para las herramientas de corrección
// (gradingTools.ts). Lógica pura, sin IA ni base de datos.
//
// Por qué existe: en el benchmark el modelo declaró "resultado correcto" en
// inversas que tenían una columna entera mal. Comparar dos matrices elemento
// por elemento, multiplicar o aplicar una operación entre filas es trabajo
// mecánico que una función hace siempre bien y un modelo no. Todo se calcula
// con fracciones exactas (bigint), nunca con decimales, para que 1/3 sea 1/3.
//
// Límite: solo números. Una matriz con parámetros ("a - 1", "k + 2") se
// rechaza con un mensaje claro; esos casos los sigue razonando el modelo.

export interface Fraction {
    n: bigint; // numerador (lleva el signo)
    d: bigint; // denominador, siempre > 0
}

export type MatrixInput = Array<Array<string | number>>;
export type Matrix = Fraction[][];

function gcd(a: bigint, b: bigint): bigint {
    a = a < BigInt(0) ? -a : a;
    b = b < BigInt(0) ? -b : b;
    while (b !== BigInt(0)) [a, b] = [b, a % b];
    return a;
}

export function fraction(n: bigint, d: bigint = BigInt(1)): Fraction {
    if (d === BigInt(0)) throw new Error("División por cero.");
    if (d < BigInt(0)) { n = -n; d = -d; }
    const g = gcd(n, d) || BigInt(1);
    return { n: n / g, d: d / g };
}

export const ZERO = fraction(BigInt(0));
export const ONE = fraction(BigInt(1));

export function add(a: Fraction, b: Fraction): Fraction { return fraction(a.n * b.d + b.n * a.d, a.d * b.d); }
export function mul(a: Fraction, b: Fraction): Fraction { return fraction(a.n * b.n, a.d * b.d); }
export function equals(a: Fraction, b: Fraction): boolean { return a.n === b.n && a.d === b.d; }

export function formatFraction(f: Fraction): string {
    return f.d === BigInt(1) ? f.n.toString() : `${f.n}/${f.d}`;
}

/**
 * Lee un número escrito como lo escribiría un alumno o una transcripción:
 * "3", "-1/2", "+1", "0.5", "1,5", "−3" (signo menos tipográfico),
 * "\frac{3}{2}", "-\frac{1}{2}", "(3/2)". Lanza un Error si no es un número
 * (por ejemplo si trae un parámetro: "a-1").
 */
export function parseNumber(value: string | number): Fraction {
    if (typeof value === "number") {
        if (!Number.isFinite(value)) throw new Error(`"${value}" no es un número.`);
        value = String(value);
    }
    const original = value;
    let s = value
        .replace(/[−–—]/g, "-") // signos menos tipográficos
        .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "($1)/($2)")
        .replace(/[\s$]/g, "")
        .replace(/\\left|\\right/g, "");
    // Paréntesis redundantes: "(3)/(2)" → "3/2", "(-1/2)" → "-1/2", "-(1)/(2)" → "-1/2".
    s = s.replace(/[()]/g, "");
    if (s.startsWith("+")) s = s.slice(1);

    const frac = /^(-?\d+)\/(-?\d+)$/.exec(s);
    if (frac) return fraction(BigInt(frac[1]), BigInt(frac[2]));
    const dec = /^(-?)(\d*)[.,](\d+)$/.exec(s);
    if (dec) {
        const scale = BigInt("1" + "0".repeat(dec[3].length));
        const abs = BigInt(dec[2] || "0") * scale + BigInt(dec[3]);
        return fraction(dec[1] ? -abs : abs, scale);
    }
    if (/^-?\d+$/.test(s)) return fraction(BigInt(s));
    throw new Error(`"${original}" no es un número (las herramientas no admiten parámetros ni expresiones).`);
}

export function parseMatrix(input: unknown, name = "matriz"): Matrix {
    if (!Array.isArray(input) || input.length === 0) throw new Error(`La ${name} debe ser una lista de filas no vacía.`);
    const rows = input.map((row, i) => {
        if (!Array.isArray(row) || row.length === 0) throw new Error(`La fila ${i + 1} de la ${name} debe ser una lista de números no vacía.`);
        return row.map((cell, j) => {
            if (typeof cell !== "string" && typeof cell !== "number") throw new Error(`El elemento (${i + 1}, ${j + 1}) de la ${name} no es un número.`);
            try {
                return parseNumber(cell);
            } catch (e) {
                throw new Error(`Elemento (${i + 1}, ${j + 1}) de la ${name}: ${(e as Error).message}`);
            }
        });
    });
    const width = rows[0].length;
    if (rows.some((r) => r.length !== width)) throw new Error(`La ${name} no es rectangular: sus filas tienen distinto largo.`);
    return rows;
}

export function formatMatrix(m: Matrix): string[][] {
    return m.map((row) => row.map(formatFraction));
}

export function identity(size: number): Matrix {
    return Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => (i === j ? ONE : ZERO)));
}

export function multiply(a: Matrix, b: Matrix): Matrix {
    if (a[0].length !== b.length) {
        throw new Error(`No se pueden multiplicar: la primera matriz tiene ${a[0].length} columnas y la segunda ${b.length} filas.`);
    }
    return a.map((row) =>
        b[0].map((_, j) => row.reduce((sum, cell, k) => add(sum, mul(cell, b[k][j])), ZERO)),
    );
}

export interface MatrixDifference {
    fila: number; // desde 1
    columna: number; // desde 1
    a: string;
    b: string;
}

export interface MatrixComparison {
    iguales: boolean;
    mismaDimension: boolean;
    dimensionA: string;
    dimensionB: string;
    elementosIguales: number;
    elementosTotales: number;
    diferencias: MatrixDifference[];
    filasIguales: number[]; // desde 1
    columnasIguales: number[]; // desde 1
}

/** Compara dos matrices elemento por elemento, con fracciones exactas. */
export function compareMatrices(a: Matrix, b: Matrix): MatrixComparison {
    const dimensionA = `${a.length}x${a[0].length}`;
    const dimensionB = `${b.length}x${b[0].length}`;
    if (dimensionA !== dimensionB) {
        return { iguales: false, mismaDimension: false, dimensionA, dimensionB, elementosIguales: 0, elementosTotales: 0, diferencias: [], filasIguales: [], columnasIguales: [] };
    }
    const diferencias: MatrixDifference[] = [];
    for (let i = 0; i < a.length; i++) {
        for (let j = 0; j < a[0].length; j++) {
            if (!equals(a[i][j], b[i][j])) {
                diferencias.push({ fila: i + 1, columna: j + 1, a: formatFraction(a[i][j]), b: formatFraction(b[i][j]) });
            }
        }
    }
    const total = a.length * a[0].length;
    const badRows = new Set(diferencias.map((d) => d.fila));
    const badCols = new Set(diferencias.map((d) => d.columna));
    return {
        iguales: diferencias.length === 0,
        mismaDimension: true,
        dimensionA,
        dimensionB,
        elementosIguales: total - diferencias.length,
        elementosTotales: total,
        diferencias,
        filasIguales: a.map((_, i) => i + 1).filter((i) => !badRows.has(i)),
        columnasIguales: a[0].map((_, j) => j + 1).filter((j) => !badCols.has(j)),
    };
}

// ── Operaciones elementales entre filas ─────────────────────────────────────

export type RowOperation =
    | { kind: "swap"; a: number; b: number } // índices desde 1
    | { kind: "assign"; target: number; terms: Array<{ row: number; coef: Fraction }> };

/**
 * Interpreta una operación entre filas como la anotan los alumnos:
 *   "F2 = F2 - 2F1"      "F1 = F1 + 5/2 F3"     "F2 = -1/2 F2"
 *   "F3 -> F3 - F1"      "F_2 = F_2 - 2F_1"     "F1 <-> F3" (intercambio)
 * También acepta "R" o "E" en vez de "F" y \frac{a}{b} como coeficiente.
 */
export function parseRowOperation(text: string): RowOperation {
    const original = text;
    const s = text
        .replace(/[−–—]/g, "-")
        .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "($1/$2)")
        .replace(/\\cdot|\\times|·|×/g, "*")
        .replace(/\\leftrightarrow|↔|⟷|<=>/g, "<->")
        .replace(/\\rightarrow|\\to|→|⟶/g, "->")
        .replace(/\\leftarrow|←/g, "=")
        .replace(/[\s_{}$\\]/g, "")
        .replace(/[Rrf]/g, "F");

    const swap = /^F(\d+)<->F(\d+)$/.exec(s);
    if (swap) return { kind: "swap", a: Number(swap[1]), b: Number(swap[2]) };

    const assign = /^F(\d+)(?:=|->)(.+)$/.exec(s);
    if (!assign) throw new Error(`No entiendo la operación "${original}". Formato esperado: "F2 = F2 - 2F1" o "F1 <-> F3".`);
    const target = Number(assign[1]);
    const rhs = assign[2];
    // Tres formas de término, probadas en cada posición:
    //   coeficiente después  "F2*(-1/2)"   división  "F3/2"   coeficiente antes  "-2F1", "5/2F3", "F1"
    const after = /([+-]?)F(\d+)\*\(?(-?\d+(?:\/\d+)?)\)?/y;
    const divided = /([+-]?)F(\d+)\/(\d+)/y;
    const before = /([+-]?)(\(-?\d+\/\d+\)|\d+\/\d+|\d+(?:[.,]\d+)?|)\*?F(\d+)/y;
    const terms: Array<{ row: number; coef: Fraction }> = [];
    const signed = (sign: string, magnitude: Fraction) => (sign === "-" ? mul(magnitude, fraction(-BigInt(1))) : magnitude);
    let consumed = 0;
    while (consumed < rhs.length) {
        after.lastIndex = divided.lastIndex = before.lastIndex = consumed;
        let m: RegExpExecArray | null;
        if ((m = after.exec(rhs))) {
            terms.push({ row: Number(m[2]), coef: signed(m[1], parseNumber(m[3])) });
            consumed = after.lastIndex;
        } else if ((m = divided.exec(rhs))) {
            terms.push({ row: Number(m[2]), coef: signed(m[1], fraction(BigInt(1), BigInt(m[3]))) });
            consumed = divided.lastIndex;
        } else if ((m = before.exec(rhs))) {
            terms.push({ row: Number(m[3]), coef: signed(m[1], m[2] ? parseNumber(m[2]) : ONE) });
            consumed = before.lastIndex;
        } else {
            break;
        }
    }
    if (terms.length === 0 || consumed !== rhs.length) {
        throw new Error(`No entiendo la operación "${original}". Formato esperado: "F2 = F2 - 2F1", con coeficientes numéricos.`);
    }
    return { kind: "assign", target, terms };
}

export function applyRowOperation(m: Matrix, op: RowOperation): Matrix {
    const check = (row: number) => {
        if (!Number.isInteger(row) || row < 1 || row > m.length) throw new Error(`La fila F${row} no existe: la matriz tiene ${m.length} filas.`);
    };
    const out = m.map((row) => [...row]);
    if (op.kind === "swap") {
        check(op.a); check(op.b);
        [out[op.a - 1], out[op.b - 1]] = [out[op.b - 1], out[op.a - 1]];
        return out;
    }
    check(op.target);
    op.terms.forEach((t) => check(t.row));
    // Se calcula con las filas ANTES de la operación (como al escalonar a mano).
    out[op.target - 1] = m[0].map((_, j) => op.terms.reduce((sum, t) => add(sum, mul(t.coef, m[t.row - 1][j])), ZERO));
    return out;
}
