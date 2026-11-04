// 10-sep-2026: extraído de api/courses/[id]/enrollments/import/route.ts para
// que la matrícula manual (POST /enrollments) y la importación masiva usen
// EXACTAMENTE las mismas reglas de identidad. Si divergen, el mismo alumno
// termina con dos cuentas distintas y sus entregas se reparten entre ambas.
//
// Actualizado el mismo día: el correo del alumno ahora es el correo REAL que
// se ingresa. `rutToEmail` queda solo como respaldo para filas del import que
// no traen columna de correo, y el RUT pasó a vivir en su propia columna
// (`User.rut`, opcional y única) en vez de ir disfrazado dentro del email.

/** RUT normalizado: sin puntos ni espacios, en minúsculas, conservando el guion. */
export function normalizeRut(rut: string): string {
    return rut.replace(/\./g, "").replace(/\s+/g, "").trim().toLowerCase();
}

/**
 * Correo de respaldo cuando el import no trae columna de correo.
 * NO usar para altas manuales: ahí el correo real es obligatorio.
 */
export function rutToEmail(rut: string): string {
    return `${normalizeRut(rut)}@alumnos.examai.cl`;
}

/** Correo canónico para guardar y comparar: sin espacios, en minúsculas. */
export function normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
}

/** Validación de forma, deliberadamente permisiva (no verifica que exista). */
export function isValidEmail(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/** Normaliza el nombre a Title Case, tolerando separadores y espacios sucios. */
export function formatStudentName(raw: string): string {
    return raw
        .replace(/[/\\]/g, " ")         // slash/backslash → space
        .replace(/\s+/g, " ")           // collapse multiple spaces
        .trim()
        .toLowerCase()
        .replace(/(?:^|\s)\S/g, (c) => c.toUpperCase()); // title-case (handles ñ, á, etc.)
}

// 04-nov-2026: "Ingresar exámenes" acepta el alumno como texto libre. Si no
// está matriculado, se crea y se matricula en el curso sin correo conocido:
// `User.email` es obligatorio y único, así que lleva uno interno con el dominio
// reservado `.invalid` (RFC 2606: nunca llega a nadie). Las vistas lo muestran
// como "sin correo", y matricularlo después con su correo real completa ese
// mismo registro en vez de crear otro (ver src/lib/studentPlaceholder.ts).
export const PLACEHOLDER_EMAIL_DOMAIN = "@alumnos-sin-correo.examai.invalid";

/** Correo interno de un alumno creado sin correo. `uniqueId` lo hace único (un UUID). */
export function placeholderStudentEmail(uniqueId: string): string {
    return `sin-correo-${uniqueId.toLowerCase()}${PLACEHOLDER_EMAIL_DOMAIN}`;
}

/** true si el correo es el interno de un alumno creado sin correo. */
export function isPlaceholderEmail(email: string): boolean {
    return normalizeEmail(email).endsWith(PLACEHOLDER_EMAIL_DOMAIN);
}

/** Correo para mostrar en pantalla: vacío si es el interno. */
export function displayStudentEmail(email: string): string {
    return isPlaceholderEmail(email) ? "" : email;
}

/**
 * Clave para comparar nombres de alumnos: sin tildes, minúsculas, solo letras y
 * dígitos separados por un espacio. "Pérez, María-José" → "perez maria jose".
 */
export function normalizeStudentName(value: string): string {
    return value
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

const MAX_STUDENT_NAME_LENGTH = 120;

/** Motivo por el que un nombre escrito a mano no sirve para crear un alumno, o null. */
export function newStudentNameProblem(raw: string): string | null {
    const name = formatStudentName(raw);
    const letters = normalizeStudentName(name).replace(/[^a-z]/g, "");
    if (letters.length < 2) return "Escribe el nombre del alumno.";
    if (name.length > MAX_STUDENT_NAME_LENGTH) return `El nombre no puede pasar de ${MAX_STUDENT_NAME_LENGTH} caracteres.`;
    return null;
}

export type TypedStudent =
    | { kind: "empty" }
    | { kind: "enrolled"; studentId: string }
    | { kind: "ambiguous"; count: number }
    | { kind: "new"; name: string }
    | { kind: "invalid"; reason: string };

/**
 * Interpreta lo que el profesor escribió como alumno: un matriculado (por nombre
 * o por correo, sin importar tildes ni mayúsculas), varios con el mismo nombre,
 * o un alumno nuevo. La usan la pantalla y /api/records/batch, para que ambos
 * lleguen al mismo resultado.
 */
export function resolveTypedStudent(
    text: string,
    enrolled: ReadonlyArray<{ id: string; name: string; email: string }>,
): TypedStudent {
    if (!text.trim()) return { kind: "empty" };

    if (text.includes("@")) {
        const email = normalizeEmail(text);
        const byEmail = enrolled.find((s) => normalizeEmail(s.email) === email);
        if (byEmail) return { kind: "enrolled", studentId: byEmail.id };
    }

    const key = normalizeStudentName(text);
    const byName = enrolled.filter((s) => normalizeStudentName(s.name) === key);
    if (byName.length === 1) return { kind: "enrolled", studentId: byName[0].id };
    if (byName.length > 1) return { kind: "ambiguous", count: byName.length };

    const problem = newStudentNameProblem(text);
    if (problem) return { kind: "invalid", reason: problem };
    return { kind: "new", name: formatStudentName(text) };
}
