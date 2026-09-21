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
