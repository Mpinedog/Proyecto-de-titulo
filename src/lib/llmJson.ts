// 11-oct-2026: lectura tolerante del JSON que devuelve un LLM. Único lugar con
// esta lógica; la usan grader.ts y pautaStructure.ts.
//
// Dos tolerancias:
//  1. El JSON puede venir envuelto en un bloque ```json ... ``` (o ``` ... ```).
//  2. En pruebas de matemáticas los modelos escriben LaTeX dentro de los textos
//     ("$L\vec{z}$"), y a veces lo dejan con una sola barra invertida. "\v",
//     "\h", "\l", etc. no son escapes válidos de JSON y JSON.parse rechaza toda
//     la respuesta: una corrección completa se perdía por un comentario. Si el
//     primer intento falla, se duplican las barras que no forman un escape
//     válido y se reintenta.
//
// Límite conocido: "\frac", "\beta", "\nu", "\rho" y "\theta" empiezan con un
// escape válido (\f, \b, \n, \r, \t), así que JSON.parse los acepta y el texto
// queda con un carácter de control en vez de la barra. No rompe la corrección
// (los puntajes son números), solo ensucia ese comentario.

/** Devuelve el contenido del primer bloque de código, o el texto completo. */
export function extractJsonText(rawText: string): string {
    const match = rawText.match(/```json\s*([\s\S]*?)```/) ?? rawText.match(/```\s*([\s\S]*?)```/);
    return (match?.[1] ?? rawText).trim();
}

const VALID_ESCAPES = new Set(['"', "\\", "/", "b", "f", "n", "r", "t"]);

/** Duplica las barras invertidas que no forman un escape válido de JSON. */
export function repairInvalidEscapes(jsonText: string): string {
    let out = "";
    for (let i = 0; i < jsonText.length; i++) {
        const ch = jsonText[i];
        if (ch !== "\\") { out += ch; continue; }
        const next = jsonText[i + 1];
        const validUnicode = next === "u" && /^[0-9a-fA-F]{4}$/.test(jsonText.slice(i + 2, i + 6));
        if (next !== undefined && (VALID_ESCAPES.has(next) || validUnicode)) {
            // Escape válido: se copia el par completo y se salta el segundo carácter.
            out += ch + next;
            i++;
        } else {
            out += "\\\\";
        }
    }
    return out;
}

/** Interpreta la respuesta de un LLM como JSON. Lanza SyntaxError si no se puede. */
export function parseLlmJson<T>(rawText: string): T {
    const jsonText = extractJsonText(rawText);
    try {
        return JSON.parse(jsonText) as T;
    } catch {
        return JSON.parse(repairInvalidEscapes(jsonText)) as T;
    }
}
