// 05-nov-2026: estadísticas del laboratorio de transcripción (/admin/laboratorio).
// Lógica pura, sin base ni IA, para comparar prompts del Agente de Ingesta:
// qué marcó el modelo, cuánto coinciden dos corridas y cuántos valores
// verificados a mano aparecen. Mismo criterio que los análisis de la memoria
// (Memoria/Datos validacion 2026-10/scripts/orden_mensaje.py): los números se
// normalizan (fracciones, signos) y se comparan como secuencia.

export interface TextStats {
    chars: number;
    lines: number;
    pages: number;
    numbers: number;
    matrixRows: number;
    dudoso: number;
    ilegible: number;
    tachado: number;
    resultadoFinal: number;
    encabezadoOmitido: number;
    sinEtiqueta: number;
}

function count(text: string, re: RegExp): number {
    return (text.match(re) ?? []).length;
}

/** Normaliza la notación de los números: signos unicode, \frac{a}{b}, "a / b". */
export function normalizeMath(text: string): string {
    return text
        .replace(/[−–—]/g, "-")
        .replace(/\\[dt]?frac\s*\{\s*(-?\d+)\s*\}\s*\{\s*(\d+)\s*\}/g, "$1/$2")
        .replace(/-\s+(\d)/g, "-$1")
        .replace(/(\d)\s*\/\s*(\d)/g, "$1/$2")
        .replace(/(\d),(\d)/g, "$1.$2");
}

/** Números del texto en orden (enteros, decimales y fracciones), normalizados. */
export function extractNumbers(text: string): string[] {
    return normalizeMath(text).match(/-?\d+(?:\/\d+)?(?:\.\d+)?/g) ?? [];
}

export function textStats(text: string): TextStats {
    return {
        chars: text.length,
        lines: text ? text.split("\n").length : 0,
        pages: count(text, /^=== *P[aá]gina *\d+ *===/gim),
        numbers: extractNumbers(text).length,
        // Una fila "[1 0 | -2]": entre corchetes, con al menos un número.
        matrixRows: count(text, /^\s*\[[^\]\n]*\d[^\]\n]*\]\s*$/gm),
        dudoso: count(text, /\[dudoso\]/gi),
        ilegible: count(text, /\[ilegible\]/gi),
        tachado: count(text, /\[tachado\]/gi),
        resultadoFinal: count(text, /RESULTADO FINAL:/g),
        encabezadoOmitido: count(text, /\[encabezado omitido\]/gi),
        sinEtiqueta: count(text, /\[sin etiqueta\]/gi),
    };
}

/** Largo de la subsecuencia común más larga (DP en O(n·m) con dos filas). */
export function lcsLength<T>(a: T[], b: T[]): number {
    if (a.length === 0 || b.length === 0) return 0;
    let prev = new Array<number>(b.length + 1).fill(0);
    let cur = new Array<number>(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
        }
        [prev, cur] = [cur, prev];
    }
    return prev[b.length];
}

/** Similitud 0–1 entre dos secuencias (2·LCS / (|a|+|b|), como difflib). 1 si ambas están vacías. */
export function sequenceSimilarity<T>(a: T[], b: T[]): number {
    if (a.length + b.length === 0) return 1;
    return (2 * lcsLength(a, b)) / (a.length + b.length);
}

function normalizedLines(text: string): string[] {
    return text
        .split("\n")
        .map((l) => normalizeMath(l).replace(/\s+/g, ""))
        .filter(Boolean);
}

export interface Similarity {
    // Coincidencia de la secuencia de números (lo que decide el puntaje).
    numbers: number;
    // Coincidencia de las líneas, sin contar espacios.
    lines: number;
}

export function compareTexts(a: string, b: string): Similarity {
    return {
        numbers: sequenceSimilarity(extractNumbers(a), extractNumbers(b)),
        lines: sequenceSimilarity(normalizedLines(a), normalizedLines(b)),
    };
}

/** Promedio de la similitud entre todos los pares de corridas. null con menos de dos. */
export function pairwiseAgreement(texts: string[]): Similarity | null {
    if (texts.length < 2) return null;
    let numbers = 0;
    let lines = 0;
    let pairs = 0;
    for (let i = 0; i < texts.length; i++) {
        for (let j = i + 1; j < texts.length; j++) {
            const s = compareTexts(texts[i], texts[j]);
            numbers += s.numbers;
            lines += s.lines;
            pairs++;
        }
    }
    return { numbers: numbers / pairs, lines: lines / pairs };
}

export interface UnstableNumber {
    value: string;
    // Cuántas veces aparece en cada corrida, en orden.
    perRun: number[];
}

/**
 * Números que no aparecen la misma cantidad de veces en todas las corridas: las
 * lecturas inestables (D29). Ordenados por la diferencia entre corridas.
 */
export function unstableNumbers(texts: string[]): UnstableNumber[] {
    if (texts.length < 2) return [];
    const counts = texts.map((t) => {
        const m = new Map<string, number>();
        for (const n of extractNumbers(t)) m.set(n, (m.get(n) ?? 0) + 1);
        return m;
    });
    const values = new Set(counts.flatMap((m) => [...m.keys()]));
    const out: UnstableNumber[] = [];
    for (const value of values) {
        const perRun = counts.map((m) => m.get(value) ?? 0);
        if (Math.min(...perRun) !== Math.max(...perRun)) out.push({ value, perRun });
    }
    const spread = (u: UnstableNumber) => Math.max(...u.perRun) - Math.min(...u.perRun);
    return out.sort((a, b) => spread(b) - spread(a) || a.value.localeCompare(b.value));
}

/** Compacta un texto para buscar un valor esperado sin depender de espacios ni notación. */
function compact(text: string): string {
    return normalizeMath(text).toLowerCase().replace(/\s+/g, "");
}

export interface ExpectedResult {
    value: string;
    found: boolean;
}

/**
 * Valores verificados a mano (uno por línea, p. ej. "x = 3/2" o "[1 0 -1]") que
 * aparecen en la transcripción, comparados sin espacios y con la notación normalizada.
 */
export function expectedHits(text: string, expected: string[]): ExpectedResult[] {
    const haystack = compact(text);
    return expected
        .map((v) => v.trim())
        .filter(Boolean)
        .map((value) => ({ value, found: haystack.includes(compact(value)) }));
}

export type DiffOp = { kind: "same" | "added" | "removed"; text: string };

/** Diferencia por líneas entre a (referencia) y b. Para textos largos, recorta a 1.500 líneas. */
export function lineDiff(a: string, b: string, maxLines = 1500): DiffOp[] {
    const la = a.split("\n").slice(0, maxLines);
    const lb = b.split("\n").slice(0, maxLines);
    const key = (l: string) => normalizeMath(l).replace(/\s+/g, "");
    const ka = la.map(key);
    const kb = lb.map(key);
    const n = la.length;
    const m = lb.length;
    const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            dp[i][j] = ka[i] === kb[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
    }
    const ops: DiffOp[] = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        if (ka[i] === kb[j]) {
            ops.push({ kind: "same", text: lb[j] });
            i++;
            j++;
        } else if (dp[i + 1][j] >= dp[i][j + 1]) {
            ops.push({ kind: "removed", text: la[i++] });
        } else {
            ops.push({ kind: "added", text: lb[j++] });
        }
    }
    while (i < n) ops.push({ kind: "removed", text: la[i++] });
    while (j < m) ops.push({ kind: "added", text: lb[j++] });
    return ops;
}
