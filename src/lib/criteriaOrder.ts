// 04-dic-2026: orden de las preguntas de una pauta.
//
// RubricCriteria no guarda la posición de la pregunta en la pauta, y Postgres no
// garantiza ningún orden sin ORDER BY: en el examen de Organización Industrial
// el Grader recibió la lista revuelta (la Pregunta 4 de la Parte I entre III.A (b)
// y III.A (c), las Preguntas 1 a 3 al final). Las vistas ordenaban por nombre
// alfabético, que deja «Pregunta 10» antes de «Pregunta 2» y la «Parte I»
// después de la «III».
//
// Este orden se acerca al de la pauta sin una columna nueva:
// - compara los números como números (Pregunta 2 < Pregunta 10, P1.b < P2.a);
// - un prefijo en números romanos («Parte I», «II.A», «III.B (c)») se compara
//   por su valor, así la Parte I va antes que la II y la III.
// Se usa en el prompt del Grader y en las rutas que devuelven las preguntas a
// las vistas y al Excel.

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10 };

/** Valor de un número romano en mayúsculas con I, V y X (1 a 39), o null. */
export function romanToNumber(s: string): number | null {
    if (!/^X{0,3}(IX|IV|V?I{0,3})$/.test(s) || s === "") return null;
    let total = 0;
    for (let i = 0; i < s.length; i++) {
        const v = ROMAN[s[i]];
        const next = ROMAN[s[i + 1]] ?? 0;
        total += v < next ? -v : v;
    }
    return total;
}

// «Parte II - ...», «II.A (a)», «III. Problemas», «IV) ...»: el romano tiene que
// terminar en un separador, para no leer «Vida» ni «X/Y» como romanos.
const ROMAN_PREFIX = /^(parte\s+)?([IVX]+)(?=$|[\s.\-:)–—])/i;

/** Clave de orden: el prefijo romano pasa a número arábigo. */
export function criteriaSortKey(name: string): string {
    const trimmed = name.trim();
    const m = ROMAN_PREFIX.exec(trimmed);
    if (!m) return trimmed;
    // «Parte» admite mayúsculas o minúsculas; el romano solo en mayúsculas.
    const value = romanToNumber(m[2]);
    if (value === null || m[2] !== m[2].toUpperCase()) return trimmed;
    return `${value}${trimmed.slice(m[0].length)}`;
}

const collator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

export function compareCriteriaNames(a: string, b: string): number {
    return collator.compare(criteriaSortKey(a), criteriaSortKey(b)) || collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

/** Copia ordenada de una lista de preguntas (no modifica la original). */
export function sortCriteria<T extends { name: string }>(criteria: readonly T[]): T[] {
    return [...criteria].sort((a, b) => compareCriteriaNames(a.name, b.name));
}
