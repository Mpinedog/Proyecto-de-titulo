"use client";
import { useState, type ReactNode } from "react";

// 06-nov-2026: explicación de cada métrica del laboratorio de transcripción y
// de la corrección rápida, al pasar el mouse (o con el foco del teclado) sobre
// su nombre. El cuadro va con posición fija para que no lo recorten las tablas
// con scroll horizontal. Los textos describen el cálculo de
// src/lib/transcriptionStats.ts y src/lib/transcriptionLab.ts: si cambia una
// fórmula, actualizar acá.

const SIMILARITY = "Similitud = 2 × (subsecuencia común más larga) ÷ (largo de A + largo de B): 100 % es idéntico, en el mismo orden.";

export const METRIC_HELP = {
    agreement: `Acuerdo entre corridas: se transcribe el mismo examen varias veces y se comparan todas las corridas de a pares. Números: similitud de la secuencia de números (enteros, decimales y fracciones, en orden). Líneas: lo mismo con las líneas, sin espacios. ${SIMILARITY} En el experimento, promedio de los archivos con 2 corridas o más. Mide consistencia, no acierto: el modelo puede equivocarse igual todas las veces.`,
    unstable: "Números inestables: números que no aparecen la misma cantidad de veces en todas las corridas de un examen (p. ej. un 3 que en una corrida se leyó 8). Son las lecturas que conviene revisar en el PDF. En el experimento, suma de todos los archivos.",
    reference: `Similitud con la referencia: compara cada corrida con la transcripción verificada a mano que guardaste en el archivo. Números: similitud de la secuencia de números. Líneas: similitud de las líneas sin espacios. ${SIMILARITY} Promedio de las corridas de los archivos que tienen referencia.`,
    expected: "Valores esperados: los resultados que anotaste en el archivo (uno por línea) que aparecen tal cual en la transcripción, comparando sin espacios y con la notación normalizada (−, \\frac, comas decimales). Se cuenta en cada corrida y se suma: 8/12 = 8 aciertos de 12 búsquedas.",
    marks: "[dudoso] + [ilegible]: veces que el modelo marcó una lectura como insegura o imposible de leer, en promedio por corrida. Más bajo no siempre es mejor: un modelo que nunca duda puede estar inventando.",
    tokensIn: "Tokens de entrada: todo lo que se le envía al modelo (las páginas del PDF como imágenes, el prompt y la pauta si se adjunta). Se cobran a la tarifa de entrada del modelo.",
    tokensOut: "Tokens de salida: el texto que genera el modelo, incluido su razonamiento interno si lo usa. Se cobran a la tarifa de salida, varias veces más cara que la de entrada.",
    tokens: "Tokens de entrada / salida. Entrada: todo lo que se le envía al modelo (las páginas del PDF como imágenes, el prompt y la pauta si se adjunta). Salida: el texto que genera, incluido su razonamiento interno si lo usa; se cobra varias veces más caro. Incluye las corridas fallidas, que también se cobran.",
    cost: "Costo estimado: tokens de cada llamada × precios del catálogo de modelos (models.ts), incluidos los tokens de caché. Es una estimación, no la factura del proveedor.",
    time: "Tiempo: lo que tardó el modelo en responder, en promedio por corrida.",
    runs: "Corridas: transcripciones que terminaron bien; entre paréntesis, las que fallaron o se cortaron (no cuentan en las métricas, pero sí en los tokens y el costo).",
    files: "Archivos: exámenes distintos que se transcribieron en el experimento.",
    chars: "Caracteres de la transcripción.",
    pages: "Páginas: marcas \"=== Página N ===\" que escribió el modelo.",
    numbers: "Números: cantidad de números (enteros, decimales y fracciones) que aparecen en la transcripción.",
    matrixRows: "Filas de matriz: líneas con la forma [ … ] que tienen al menos un número.",
    tachado: "[tachado]: contenido que el alumno tachó, según el modelo.",
    resultadoFinal: "Resultado final: veces que el modelo marcó \"RESULTADO FINAL:\" (lo que el alumno destacó como respuesta).",
    grade: "Nota: escala chilena de 1,0 a 7,0 sobre el puntaje; el 4,0 se alcanza con el % de aprobación de la sesión.",
    score: "Puntaje: suma de los puntajes por pregunta, como define la pauta. Si la IA no puntuó todas las preguntas, se usa el total que ella declaró (se avisa).",
    corrections: "Correcciones: veces que se corrigió (cada una queda en el historial del examen, con su ruta, tokens y costo).",
    gradeTime: "Tiempo: lo que tardó la corrección completa del examen (transcripción, si hubo, más el Grader).",
    qTokensIn: "Tokens de entrada: lo que se envió a los modelos, sumando la Ingesta (el examen como imágenes y el prompt de transcripción) y el Grader (la pauta, las instrucciones y el examen o su transcripción). Pasa el mouse sobre el número para ver el detalle por agente.",
    qTokensOut: "Tokens de salida: lo que generaron los modelos, sumando la transcripción de la Ingesta y la respuesta del Grader (razonamiento, puntajes y retroalimentación). Se cobran más caros que los de entrada.",
    qCost: "Costo estimado: tokens de cada llamada (Agente de pauta, Ingesta y Grader) × precios del catálogo de modelos. Es una estimación, no la factura del proveedor.",
    confidence: "Confianza: la que declara el propio Grader sobre su corrección (0–100 %). No está calibrada: sirve para decidir qué revisar primero.",
} as const;

export type MetricKey = keyof typeof METRIC_HELP;

/** Nombre de una métrica con su explicación al pasar el mouse. */
// focusable=false dentro de un botón (encabezados ordenables): el foco ya lo tiene el botón.
export function Help({ k, children, focusable = true }: { k: MetricKey; children: ReactNode; focusable?: boolean }) {
    const [pos, setPos] = useState<{ x: number; y: number; above: boolean } | null>(null);
    const show = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        // El cuadro mide hasta ~280 px de alto: si no cabe abajo, va arriba.
        const above = r.bottom + 290 > window.innerHeight && r.top > 290;
        setPos({ x: Math.min(Math.max(8, r.left), window.innerWidth - 336), y: above ? r.top - 6 : r.bottom + 6, above });
    };
    return (
        <span
            tabIndex={focusable ? 0 : undefined}
            aria-description={METRIC_HELP[k]}
            style={{ borderBottom: "1px dotted currentColor", cursor: "help" }}
            onMouseEnter={(e) => show(e.currentTarget)}
            onMouseLeave={() => setPos(null)}
            onFocus={(e) => show(e.currentTarget)}
            onBlur={() => setPos(null)}
        >
            {children}
            {pos && (
                <span
                    role="tooltip"
                    className="shadow rounded-2 p-2 text-body bg-body border"
                    style={{
                        position: "fixed",
                        left: pos.x,
                        top: pos.y,
                        transform: pos.above ? "translateY(-100%)" : undefined,
                        width: 320,
                        zIndex: 1080,
                        fontSize: "0.78rem",
                        fontWeight: 400,
                        lineHeight: 1.4,
                        textTransform: "none",
                        letterSpacing: "normal",
                        whiteSpace: "normal",
                        textAlign: "left",
                        pointerEvents: "none",
                    }}
                >
                    {METRIC_HELP[k]}
                </span>
            )}
        </span>
    );
}
