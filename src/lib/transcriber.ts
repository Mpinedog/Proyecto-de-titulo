import type Anthropic from "@anthropic-ai/sdk";
import type { StudentInput } from "@/lib/grader";
import { markTraceFailed, runLlm } from "@/lib/llmRun";
import { PROVIDERS, TRANSCRIBE_MODEL, getModel } from "@/lib/models";

// 18-oct-2026: Agente de Ingesta — primer paso de la corrección en dos pasos
// (propuesta de Joaquín, benchmark del 11 y 12 de octubre). Transcribe el
// examen escaneado a texto, sin corregir; después el Grader puntúa sobre esa
// transcripción (grader.ts, GradingContext.transcription). Separa la lectura
// de la letra manuscrita de la evaluación académica: en el benchmark, la
// variación del total entre corridas bajó de 1,18 a 0,78 pts.
//
// No es el OCR que se sacó el 26-sep (Google Cloud Vision, que fallaba con
// letra manuscrita y matrices): es un LLM multimodal que lee el PDF nativo.
//
// Se activa por asignatura en la tabla de ruteo (RoutingPolicy.twoStep,
// apagado por defecto). La transcripción se guarda en la entrega y se reutiliza
// al volver a corregir mientras el archivo no cambie (gradingService.ts).

// Prompt validado en el benchmark (transcribe.tmp.test.ts, 12-oct-2026), más la
// regla 8: no copiar datos personales del encabezado (incidente del examen A2,
// donde dos transcriptores copiaron el nombre y el RUT).
const SYSTEM = `Eres un transcriptor de exámenes universitarios de matemáticas escritos a mano. Tu única tarea es copiar fielmente lo que escribió el alumno. No corriges, no completas, no resuelves y no opinas sobre si está bien o mal.`;

const PROMPT = `El examen del alumno viene adjunto (PDF escaneado, escrito a mano). Transcríbelo completo, en el orden en que aparece, página por página.

Reglas:
1. Copia exactamente lo que está escrito, incluidos los errores. No arregles signos, números ni operaciones aunque veas que están mal.
2. Identifica cada pregunta y parte con la etiqueta que usó el alumno (por ejemplo "P1 a) i)"). Si no la escribió, indica "[sin etiqueta]".
3. Escribe las matrices fila por fila, con una fila por línea y los elementos separados por espacios, dentro de corchetes. En las matrices aumentadas separa la parte derecha con "|". Usa fracciones como 3/2 y -1/2.
4. Copia las operaciones entre filas tal como aparecen (por ejemplo "F2 = F2 - 2F1").
5. Lo tachado se omite; anota "[tachado]" en su lugar. Si algo no se puede leer, escribe "[ilegible]". Si dudas entre dos lecturas, escribe la más probable seguida de "[dudoso]". No adivines.
6. Si el alumno encierra o destaca un resultado como respuesta final, márcalo con "RESULTADO FINAL:" antes de copiarlo.
7. No agregues comentarios, resúmenes ni evaluación. Solo la transcripción, en texto plano.
8. No copies el nombre, el RUT ni otros datos personales del encabezado de las hojas: en su lugar escribe "[encabezado omitido]".

Empieza cada página con una línea "=== Página N ===".`;

// Transcripción más corta que esto = el modelo no leyó el examen (respuesta
// vacía o una disculpa); se corrige en un paso.
const MIN_TRANSCRIPTION_CHARS = 40;

export interface Transcription {
    text: string;
    modelUsed: string;
    traceId: string | null;
}

/**
 * Modelo transcriptor: TRANSCRIBE_MODEL del entorno o el de models.ts. null si
 * no está en el catálogo o falta la clave de su proveedor.
 */
export function transcribeModel(): string | null {
    const id = process.env.TRANSCRIBE_MODEL?.trim() || TRANSCRIBE_MODEL;
    const model = getModel(id);
    if (!model || !process.env[PROVIDERS[model.provider].envKey]?.trim()) return null;
    return model.id;
}

// RUT chileno con puntos (12.345.678-9) o sin ellos (12345678-9). Se exige el
// guion con el dígito verificador para no tocar números de las respuestas.
const RUT_PATTERN = /\b\d{1,2}(?:\.\d{3}){2}\s*-\s*[\dkK]\b|\b\d{7,8}\s*-\s*[\dkK]\b/g;
// Línea con una etiqueta de datos personales al comienzo ("Nombre: …", "RUT: …").
const LABELED_LINE = /^(\s*(?:nombre(?:\s+completo)?|rut|run)\s*[:.-])[^\n]*/gim;

/**
 * Respaldo de la regla 8 del prompt: borra los RUT y las líneas "Nombre:" /
 * "RUT:" que el modelo haya copiado igual, antes de guardar la transcripción.
 */
export function redactPersonalData(text: string): string {
    return text.replace(LABELED_LINE, "$1 [omitido]").replace(RUT_PATTERN, "[RUT omitido]");
}

/**
 * Transcribe el examen. Lanza un Error si no hay transcriptor disponible o si la
 * transcripción no sirve (cortada, vacía); quien llama corrige en un paso.
 */
export async function transcribeExam(
    input: StudentInput,
    ids: { assessmentId: string; submissionId: string; routingPolicyId?: string | null },
): Promise<Transcription> {
    const model = transcribeModel();
    if (!model) throw new Error("no hay un modelo transcriptor disponible (revisa TRANSCRIBE_MODEL y la clave de su proveedor)");

    const examBlock: Anthropic.ContentBlockParam =
        input.kind === "image"
            ? { type: "image", source: { type: "base64", media_type: input.mediaType, data: input.data } }
            : { type: "document", source: { type: "base64", media_type: "application/pdf", data: input.data } };

    const run = await runLlm({
        agentRole: "Ingesta",
        model,
        temperature: 0,
        maxTokens: 16000,
        // 18-oct-2026: en resolución alta encontró 17 de 21 resultados verificados
        // a mano, contra 13 de 21 en la resolución por defecto (3 corridas × 8
        // exámenes, Memoria/Datos validacion 2026-10/VARIACION_TRANSCRIPCION.md).
        mediaResolution: "high",
        // 31-oct-2026: copiar no requiere juicio y el razonamiento se cobra como salida.
        minimalThinking: true,
        system: SYSTEM,
        userPrompt: PROMPT,
        content: [examBlock, { type: "text", text: PROMPT }],
        assessmentId: ids.assessmentId,
        submissionId: ids.submissionId,
        routingPolicyId: ids.routingPolicyId ?? null,
    });

    // Una transcripción cortada deja preguntas sin leer, que el Grader puntuaría
    // con 0. runLlm ya dejó la ejecución marcada como "truncado".
    if (run.truncated) throw new Error("la transcripción se cortó antes de terminar");
    const text = redactPersonalData(run.text.trim());
    if (text.length < MIN_TRANSCRIPTION_CHARS) {
        await markTraceFailed(run.traceId, "sin_resultado", "La transcripción vino vacía.");
        throw new Error("la transcripción vino vacía");
    }
    return { text, modelUsed: run.modelUsed, traceId: run.traceId };
}
