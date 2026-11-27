// Sugerir el alumno de un archivo en «Ingresar exámenes» a partir de su
// nombre (RUT, palabras del nombre o nombre todo junto). Estaba dentro de la
// página; 27-nov-2026 se mueve acá para probarlo y se endurece:
//
// - Con Antropología Médica (27-nov), un archivo «Ana Rojas V.pdf» se sugería
//   como otra alumna matriculada «Ana Soto Vera»: bastaba el nombre de pila
//   (1 de 3 palabras = 0,33, sobre el umbral de 0,3), y la página ofrecía
//   reemplazar la entrega de la otra alumna (pasó dos veces). Ahora,
//   si el archivo trae dos o más palabras, tienen que coincidir al menos dos.
// - Si dos alumnos empatan en la mejor coincidencia, no se sugiere ninguno.

export type MatchableStudent = { id: string; name: string; email: string };
export type FileMatchLevel = "rut" | "high" | "low" | "none";

// Normalización común a nombres y archivos: sin tildes, minúsculas, solo
// letras, dígitos y espacios.
function norm(s: string): string {
    return s
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

// BalbiCapellaro → Balbi Capellaro
function splitCamelCase(s: string): string {
    return s.replace(/([a-z])([A-Z])/g, "$1 $2");
}

function tokenize(s: string): Set<string> {
    return new Set(
        norm(splitCamelCase(s).replace(/[_\-]/g, " "))
            .split(/\s+/)
            .filter((w) => w.length >= 2),
    );
}

export function matchStudentFile<S extends MatchableStudent>(
    filename: string,
    students: S[],
): { student: S | null; level: FileMatchLevel } {
    if (students.length === 0) return { student: null, level: "none" };

    const base = filename.replace(/\.[^.]+$/, "");

    // 1. RUT (sin puntos: "12.345.678-5" y "12345678-5" valen igual).
    const rutMatch = base.replace(/\./g, "").match(/\b(\d{7,8})-?([\dkK])\b/);
    if (rutMatch) {
        const rutKey = `${rutMatch[1]}-${rutMatch[2].toLowerCase()}`;
        const found = students.find((s) => s.email.startsWith(rutKey));
        if (found) return { student: found, level: "rut" };
    }

    // 2. Palabras del nombre: separadas (CamelCase, guiones, espacios) o todo
    //    junto en minúsculas ("balbicapellaroclementeandres", con palabras de 4+ letras).
    const fileWords = tokenize(base);
    const fileFlat = norm(base.replace(/[_\-]/g, ""));
    // Un archivo con una sola palabra (o todo junto) puede calzar con una; con
    // varias palabras, una sola en común suele ser solo el nombre de pila.
    const minHits = fileWords.size >= 2 ? 2 : 1;

    // 26-nov-2026: los números identifican (folio, número de lista): "Folio_04"
    // y "Folio 01" comparten "folio"; si los dos traen números, tienen que ser los mismos.
    const asNumber = (w: string) => String(Number(w));
    const fileNumbers = new Set([...fileWords].filter((w) => /^\d+$/.test(w)).map(asNumber));

    let best: S | null = null;
    let bestScore = 0;
    let tie = false;

    for (const student of students) {
        const nameWords = [...tokenize(student.name)];
        if (nameWords.length === 0) continue;

        const nameNumbers = nameWords.filter((w) => /^\d+$/.test(w)).map(asNumber);
        if (fileNumbers.size > 0 && nameNumbers.length > 0 && !nameNumbers.every((n) => fileNumbers.has(n))) continue;

        const wordHits = nameWords.filter((w) => fileWords.has(w)).length;
        const substrHits = nameWords.filter((w) => w.length >= 4 && fileFlat.includes(w)).length;
        const hits = Math.max(wordHits, substrHits);
        if (hits < Math.min(minHits, nameWords.length)) continue;

        const score = hits / nameWords.length;
        if (score > bestScore) {
            bestScore = score;
            best = student;
            tie = false;
        } else if (score === bestScore && score > 0) {
            tie = true;
        }
    }

    if (!best || tie) return { student: null, level: "none" };
    if (bestScore >= 0.6) return { student: best, level: "high" };
    if (bestScore >= 0.3) return { student: best, level: "low" };
    return { student: null, level: "none" };
}
