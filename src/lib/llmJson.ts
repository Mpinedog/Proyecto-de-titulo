// 11-oct-2026: lectura tolerante del JSON que devuelve un LLM. Único lugar con
// esta lógica; la usan grader.ts y pautaStructure.ts.
//
// Tres tolerancias:
//  1. El JSON puede venir envuelto en un bloque ```json ... ``` (o ``` ... ```).
//  2. En pruebas de matemáticas los modelos escriben LaTeX dentro de los textos
//     ("$L\vec{z}$"), y a veces lo dejan con una sola barra invertida. "\v",
//     "\h", "\l", etc. no son escapes válidos de JSON y JSON.parse rechaza toda
//     la respuesta: una corrección completa se perdía por un comentario. Si el
//     primer intento falla, se duplican las barras que no forman un escape
//     válido y se reintenta.
//  3. El JSON puede venir rodeado de otro texto (razonamiento previo, código):
//     se toma el primer objeto con llaves balanceadas que sea JSON válido.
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

/**
 * Busca el primer objeto JSON completo ("{ … }" con llaves balanceadas) dentro
 * de un texto que trae otras cosas alrededor. Respeta las cadenas, para no
 * contar llaves que están dentro de un texto. Devuelve null si no hay ninguno.
 */
export function findJsonObject(text: string): string | null {
    for (let start = text.indexOf("{"); start !== -1; start = text.indexOf("{", start + 1)) {
        let depth = 0;
        let inString = false;
        for (let i = start; i < text.length; i++) {
            const ch = text[i];
            if (inString) {
                if (ch === "\\") i++; // salta el carácter escapado
                else if (ch === '"') inString = false;
            } else if (ch === '"') {
                inString = true;
            } else if (ch === "{") {
                depth++;
            } else if (ch === "}") {
                depth--;
                if (depth === 0) {
                    const candidate = text.slice(start, i + 1);
                    if (tryParse(candidate) !== undefined) return candidate;
                    break; // este "{" no abre un objeto válido: probar el siguiente
                }
            }
        }
    }
    return null;
}

/**
 * 09-nov-2026: escapa los caracteres de control (salto de línea, tabulación…)
 * que vienen sin escapar dentro de un texto JSON. Gemini a veces escribe el
 * «razonamiento» en varios párrafos con saltos de línea reales; JSON.parse los
 * rechaza y, antes de esto, findJsonObject terminaba tomando el primer objeto
 * válido de adentro (el puntaje de una sola pregunta) y la corrección fallaba
 * como «respuesta deforme». Fuera de los textos no cambia nada.
 */
export function escapeControlCharsInStrings(jsonText: string): string {
    let out = "";
    let inString = false;
    for (let i = 0; i < jsonText.length; i++) {
        const ch = jsonText[i];
        if (!inString) {
            if (ch === '"') inString = true;
            out += ch;
            continue;
        }
        if (ch === "\\") {
            out += ch + (jsonText[i + 1] ?? "");
            i++;
        } else if (ch === '"') {
            inString = false;
            out += ch;
        } else if (ch < " ") {
            out += ch === "\n" ? "\\n" : ch === "\r" ? "\\r" : ch === "\t" ? "\\t" : `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`;
        } else {
            out += ch;
        }
    }
    return out;
}

function tryParse(jsonText: string): unknown {
    for (const candidate of [
        jsonText,
        repairInvalidEscapes(jsonText),
        escapeControlCharsInStrings(jsonText),
        escapeControlCharsInStrings(repairInvalidEscapes(jsonText)),
    ]) {
        try {
            return JSON.parse(candidate);
        } catch {
            // probar la siguiente reparación
        }
    }
    return undefined;
}

/**
 * Interpreta la respuesta de un LLM como JSON. Lanza SyntaxError si no se puede.
 * Orden: el texto (o su bloque de código) tal cual; con los escapes reparados;
 * y, si aún falla, el primer objeto JSON que aparezca dentro del texto.
 */
export function parseLlmJson<T>(rawText: string): T {
    const direct = tryParse(extractJsonText(rawText));
    if (direct !== undefined) return direct as T;
    // 12-oct-2026: algunos modelos rodean el JSON con otro texto: Amazon Nova
    // antepone su razonamiento entre <thinking>…</thinking>, y Llama 4 Maverick
    // lo entrega como código ("respuesta = { … }").
    const embedded = findJsonObject(rawText);
    if (embedded !== null) return tryParse(embedded) as T;
    throw new SyntaxError("La respuesta no contiene un objeto JSON válido.");
}
