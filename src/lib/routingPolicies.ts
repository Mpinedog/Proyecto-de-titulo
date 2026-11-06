import type { RoutingPolicy } from "@prisma/client";
import { prisma } from "./prisma";
import { DEFAULT_MODEL } from "./models";
import { ensureModelCatalog } from "./bedrockCatalog";

// 27-sep-2026: políticas por defecto de la tabla de ruteo (RoutingPolicy).
// Se crean solas la primera vez que se consultan y después viven en la base:
// el benchmark (OE7) las ajusta por asignatura (source = "benchmark") y este
// archivo nunca sobrescribe una fila existente.
//
// Todas parten con DEFAULT_MODEL (Gemini 3.6 Flash desde el 31-oct-2026; antes
// Claude Sonnet 4.6) y sin razonamiento extendido, que en Gemini equivale al
// nivel mínimo ("low"), como en el benchmark. Las guías son una primera versión: hay que validarlas con los
// ayudantes de cada ramo (TODO P1.10).

export const GENERAL_SUBJECT = "general";

const COMMON_RULES = `- Sigue la distribución de puntaje de la pauta: cada parte o paso con puntaje propio se evalúa por separado, y el puntaje de la pregunta es la suma de lo que obtuvo en cada parte.
- Arrastre de error: si un error aritmético temprano cambia un resultado intermedio pero el procedimiento posterior es correcto con ese valor, descuenta solo el paso donde ocurrió el error.
- Distingue errores conceptuales (método o propiedad mal aplicados, que descuentan más) de errores de cálculo.
- Acepta procedimientos alternativos válidos y resultados equivalentes aunque no tengan la forma de la pauta, si están justificados.
- Si una parte está en blanco o es ilegible, asígnale 0 y dilo en el comentario; no supongas contenido que no está escrito.`;

interface DefaultPolicy {
    subject: string;
    label: string;
    temperature: number;
    guidance: string;
}

const DEFAULT_POLICIES: DefaultPolicy[] = [
    {
        subject: "algebra_lineal",
        label: "Álgebra Lineal",
        temperature: 0.1,
        guidance: `GUÍA DE CORRECCIÓN — ÁLGEBRA LINEAL
${COMMON_RULES}
- Operaciones con matrices: verifica dimensiones compatibles y el orden de los productos (en general AB ≠ BA), (AB)^t = B^t A^t y (AB)^-1 = B^-1 A^-1.
- Eliminación gaussiana y Gauss-Jordan: revisa cada operación elemental por fila; acepta formas escalonadas distintas si son equivalentes.
- En preguntas del tipo "determine si…" (simetría, invertibilidad, independencia lineal, pertenencia a un subespacio) la conclusión sin justificación no obtiene el puntaje completo.
- Discusión de sistemas con parámetros: verifica que se analicen todos los casos (compatible determinado, indeterminado, incompatible) comparando el rango de la matriz de coeficientes con el de la ampliada.
- Acepta bases distintas de un mismo subespacio y parametrizaciones equivalentes del conjunto solución.
- Si la pregunta exige un método (p. ej., usar la factorización LU), el resultado correcto por otro método no obtiene el puntaje del método.`,
    },
    {
        subject: "calculo",
        label: "Cálculo",
        temperature: 0.1,
        guidance: `GUÍA DE CORRECCIÓN — CÁLCULO
${COMMON_RULES}
- Límites: verifica el tratamiento de formas indeterminadas y que L'Hôpital se use solo donde corresponde.
- Derivadas: revisa la regla de la cadena, del producto y del cociente; en derivación implícita, que se derive respecto de la variable correcta.
- Integrales: revisa la técnica (sustitución, partes, fracciones parciales), los límites de integración al cambiar de variable y la constante de integración en las indefinidas.
- Aplicaciones (optimización, tasas relacionadas, áreas y volúmenes): evalúa el planteamiento, las unidades y que se justifique lo pedido (p. ej., que un punto crítico es máximo o mínimo).
- No exijas la forma simplificada de la pauta salvo que la pregunta la pida.`,
    },
    {
        subject: "edo",
        label: "Ecuaciones Diferenciales",
        temperature: 0.1,
        guidance: `GUÍA DE CORRECCIÓN — ECUACIONES DIFERENCIALES
${COMMON_RULES}
- Verifica que el método corresponda al tipo de ecuación (separable, lineal de primer orden, exacta, coeficientes constantes, coeficientes indeterminados, variación de parámetros, transformada de Laplace).
- Revisa la ecuación característica y sus raíces, la forma de la solución homogénea y de la particular (incluida la corrección por resonancia) y la solución general.
- Condiciones iniciales o de borde: un error al despejar las constantes descuenta solo esa parte.
- Acepta formas equivalentes de la solución (constantes renombradas, funciones hiperbólicas en vez de exponenciales).
- Si puedes, comprueba la solución del estudiante sustituyéndola en la ecuación.`,
    },
    {
        subject: GENERAL_SUBJECT,
        label: "General",
        temperature: 0.2,
        guidance: `GUÍA DE CORRECCIÓN — GENERAL
${COMMON_RULES}
- Evalúa la comprensión de los conceptos, la calidad de la justificación y la claridad de la respuesta.
- Asigna puntaje parcial cuando la comprensión es parcial.`,
    },
];

// 06-nov-2026: para la edición de la tabla desde Configuración (solo ADMIN):
// las asignaturas por defecto no se pueden borrar (getRoutingPolicies las
// volvería a crear) y se pueden restablecer a estos valores.
export function isDefaultSubject(subject: string): boolean {
    return DEFAULT_POLICIES.some((d) => d.subject === subject);
}

/** Valores de fábrica de una asignatura por defecto (null si no lo es). */
export function defaultPolicyValues(subject: string) {
    const d = DEFAULT_POLICIES.find((p) => p.subject === subject);
    if (!d) return null;
    return {
        label: d.label,
        model: DEFAULT_MODEL,
        thinking: "off" as const,
        effort: null,
        temperature: d.temperature,
        guidance: d.guidance,
        twoStep: false,
        tools: false,
    };
}

/**
 * Todas las políticas de la tabla de ruteo, por nombre y con General al final.
 * Si falta alguna de las por defecto (base nueva, o se agregó una asignatura
 * en este archivo), se crea.
 */
export async function getRoutingPolicies(): Promise<RoutingPolicy[]> {
    // 06-nov-2026: el Router y quien valide la tabla necesitan los modelos de Bedrock.
    await ensureModelCatalog();
    let policies = await prisma.routingPolicy.findMany();
    const existing = new Set(policies.map((p) => p.subject));
    const missing = DEFAULT_POLICIES.filter((d) => !existing.has(d.subject));
    if (missing.length > 0) {
        await prisma.routingPolicy.createMany({
            data: missing.map((d) => ({
                subject: d.subject,
                label: d.label,
                model: DEFAULT_MODEL,
                thinking: "off",
                temperature: d.temperature,
                guidance: d.guidance,
                source: "default",
            })),
            skipDuplicates: true,
        });
        policies = await prisma.routingPolicy.findMany();
    }
    // En JS y no en SQL: la intercalación de Postgres deja "Álgebra" después de la "Z".
    return policies.sort((a, b) =>
        a.subject === GENERAL_SUBJECT ? 1 : b.subject === GENERAL_SUBJECT ? -1 : a.label.localeCompare(b.label, "es"),
    );
}
