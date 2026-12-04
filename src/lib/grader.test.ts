import { describe, expect, it } from "vitest";
import { GRADER_INSTRUCTIONS_TEMPLATE, buildGraderPrompts, readGraderResponse, renderTemplate, type GradingContext } from "./grader";

// 06-nov-2026: copia literal del armado del prompt anterior a las plantillas.
// Las plantillas por defecto tienen que dar exactamente el mismo texto.
// 27-sep-2026: la guía de corrección ya no se elige entre tres modos fijos
// (matemática/humanidades/general, por keywords): viene de la política de la
// asignatura en la tabla de ruteo (RoutingPolicy.guidance).
function legacySystem(guidance: string): string {
    return `Eres un corrector de pruebas universitarias experto. Usas el sistema de evaluación chileno: notas de 1.0 a 7.0, donde 4.0 es la nota mínima de aprobación (el % exacto de aprobación para llegar a 4.0 te lo indican las instrucciones de abajo). Tu tarea es evaluar la respuesta de un estudiante comparándola contra la pauta de corrección adjunta a este mensaje. Debes ser justo, preciso y dar retroalimentación constructiva en español.

${guidance}`;
}

// 18-oct-2026: instrucciones de las herramientas de cálculo (gradingTools.ts),
// las mismas del benchmark del 11-oct (dos pasos + herramientas).
const TOOLS_SECTION = `
=== HERRAMIENTAS DE CÁLCULO ===
Dispones de herramientas de cálculo exacto. Úsalas para comprobar hechos antes de puntuar:
- Antes de afirmar que un resultado numérico del alumno (una inversa, L, U, una matriz escalonada, un vector) es correcto o incorrecto, compáralo con el de la pauta usando comparar_matrices.
- Para comprobar una inversa o una factorización, usa verificar_producto.
- Si necesitas saber en qué paso del escalonamiento se equivocó el alumno, usa aplicar_operaciones_fila.
Las herramientas solo aceptan números: si una matriz tiene parámetros (a, k, p), razona esa parte sin ellas. Cuando termines de comprobar, responde únicamente con el JSON pedido.
`;

function legacyUser(ctx: GradingContext, subjectLabel: string, withTools: boolean): string {

    // 09-sep-2026: si la evaluación tiene una lista canónica de preguntas
    // (ctx.criteria, ver GradingContext más arriba), se le pide a la IA que
    // además del total reporte un desglose por pregunta usando EXACTAMENTE
    // esos códigos — así el desglose de cada alumno usa las mismas columnas
    // y se puede armar la tabla de resultados. Si no hay criteria, se pide
    // solo el total, igual que antes del 09-sep-2026.
    const hasCriteria = !!ctx.criteria && ctx.criteria.length > 0;
    const criteriaListText = hasCriteria
        ? ctx.criteria!.map((c) => `- "${c.name}" (puntaje máximo: ${c.maxScore})`).join("\n")
        : "";

    const breakdownSection = hasCriteria
        ? `
=== PREGUNTAS DE LA PAUTA (lista fija, no la cambies) ===
Estas son las preguntas ya identificadas en la pauta, con su puntaje máximo. Úsalas tal cual para el desglose que pides el punto 5 de las instrucciones — no agregues, quites ni renombres preguntas:
${criteriaListText}
`
        : "";

    const breakdownInstruction = hasCriteria
        ? `
5. Da el puntaje que obtuvo el estudiante en CADA una de las preguntas listadas arriba, siguiendo la distribución de puntaje que indica la pauta para esa pregunta (incluidos los puntajes parciales por paso, p. ej. "0.5 ptos."), entre 0 y el máximo de la pregunta, más un comentario breve. La nota de la prueba se calcula como la suma de estos puntajes, tal como lo define la pauta — "puntaje_total" debe ser exactamente esa suma.`
        : "";

    const breakdownContract = hasCriteria
        ? `,
  "puntajes_por_pregunta": [
    { "nombre": "<código exacto de la pregunta, igual al de la lista de arriba>", "puntaje": <número entre 0 y el máximo de esa pregunta>, "comentario": "<feedback breve de esa pregunta>" }
  ]`
        : "";

    return `EVALUACIÓN: ${ctx.assessmentTitle}
CURSO: ${ctx.courseName}
ASIGNATURA: ${subjectLabel}
DESCRIPCIÓN: ${ctx.assessmentDescription ?? "Sin descripción"}
PUNTAJE MÁXIMO TOTAL: ${ctx.maxTotalScore}

=== PAUTA DE CORRECCIÓN ===
La pauta de corrección (con las preguntas, las respuestas esperadas y el puntaje de cada una) viene adjunta a este mensaje como archivo, junto con la respuesta del estudiante. Revísala directamente ahí — no hay una lista de criterios aparte.
${breakdownSection}${withTools ? TOOLS_SECTION : ""}
=== RESPUESTA DEL ESTUDIANTE ===
${ctx.transcription
        ? `La respuesta del estudiante NO viene como archivo: va en este mensaje, en la sección "TRANSCRIPCIÓN DEL EXAMEN", como una transcripción literal de lo que escribió a mano, hecha antes de esta corrección. Corrige sobre esa transcripción. "[tachado]" marca contenido que el alumno tachó, "[ilegible]" lo que no se pudo leer y "[dudoso]" una lectura incierta; "RESULTADO FINAL:" marca lo que el alumno destacó como respuesta. Si una parte que decide el puntaje está marcada "[ilegible]" o "[dudoso]", dilo en el comentario de esa pregunta y baja tu "confianza".`
        : `La respuesta del estudiante también viene adjunta a este mensaje (imagen o PDF del examen, manuscrito u otro). Léela directamente desde el archivo adjunto — no hay transcripción de texto por separado.`}

=== INSTRUCCIONES ===
Evalúa la respuesta completa del estudiante comparándola contra la pauta adjunta:
1. Revisa cada pregunta de la pauta y compárala con lo que respondió el estudiante, pregunta por pregunta.
${hasCriteria
        ? `2. El puntaje total (entre 0 y ${ctx.maxTotalScore}, pueden ser decimales) es la suma de los puntajes por pregunta del punto 5, como lo define la pauta.`
        : `2. Da un solo puntaje total entre 0 y ${ctx.maxTotalScore} (pueden ser decimales) — internamente puedes sumar el puntaje de cada pregunta según la pauta, pero el resultado que entregas en "puntaje_total" es un único total.`}
3. Documenta tu razonamiento pregunta por pregunta en "razonamiento" (chain-of-thought).
4. Da retroalimentación general específica y constructiva para el estudiante.${breakdownInstruction}

Responde ÚNICAMENTE con un objeto JSON válido con esta estructura exacta:
{
  "puntaje_total": <número entre 0 y ${ctx.maxTotalScore}>,
  "razonamiento": "<análisis pregunta por pregunta, paso a paso, contra la pauta>",
  "retroalimentacion_general": "<comentario global sobre el desempeño del estudiante>",
  "confianza": <número entre 0 y 1 indicando tu confianza en la evaluación>${breakdownContract}
}`;
}

const base: GradingContext = {
    assessmentTitle: "Prueba 1",
    assessmentDescription: null,
    courseName: "Álgebra Lineal",
    maxTotalScore: 12,
    studentInput: { kind: "document", data: "" },
    pautaInput: { kind: "document", data: "" },
    criteria: [
        { id: "q1", name: "P1.a.i", maxScore: 1.5 },
        { id: "q2", name: "P2", maxScore: 10.5 },
    ],
};
const routing = { guidance: "Guía de prueba con $1 y $&.", subjectLabel: "Álgebra Lineal", tools: true };

describe("plantillas del Grader", () => {
    const cases: Array<[string, GradingContext]> = [
        ["un paso con preguntas", base],
        ["dos pasos con preguntas", { ...base, transcription: "texto" }],
        ["sin preguntas", { ...base, criteria: [] }],
        ["dos pasos sin preguntas y con descripción", { ...base, criteria: undefined, transcription: "t", assessmentDescription: "Desc" }],
    ];
    for (const [name, ctx] of cases) {
        it(`da el mismo texto que antes: ${name}`, () => {
            for (const tools of [false, true]) {
                const r = { ...routing, tools };
                const p = buildGraderPrompts(ctx, r, { extraContext: "  extra  " });
                expect(p.system).toBe(legacySystem(r.guidance));
                expect(p.user).toBe(`${legacyUser(ctx, r.subjectLabel, tools && !!ctx.transcription)}\n\n=== INSTRUCCIONES ADICIONALES ===\nextra`);
            }
        });
    }

    it("usa las plantillas propias y deja intactas las variables desconocidas", () => {
        const p = buildGraderPrompts(base, routing, {
            systemPrompt: "S: {{guia_asignatura}}",
            instructionsTemplate: "{{titulo}} / {{puntaje_maximo}} / {{no_existe}}\n{{preguntas_detalle}}",
        });
        expect(p.system).toBe("S: Guía de prueba con $1 y $&.");
        expect(p.user).toContain("Prueba 1 / 12 / {{no_existe}}");
        expect(p.user).toContain('- "P1.a.i" (puntaje máximo: 1.5)');
    });

    it("no vuelve a expandir variables que vienen dentro de un valor", () => {
        expect(renderTemplate("{{titulo}}", { titulo: "{{curso}}", curso: "x" })).toBe("{{curso}}");
        expect(GRADER_INSTRUCTIONS_TEMPLATE).toContain("{{formato_json}}");
    });
});

// 26-nov-2026: una pregunta bonus se marca en la lista y sube el tope del total.
describe("preguntas bonus en el prompt del Grader", () => {
    it("marca la pregunta bonus y permite un total sobre el máximo", () => {
        const ctx: GradingContext = {
            ...base,
            maxTotalScore: 12,
            criteria: [...(base.criteria ?? []), { id: "c-bonus", name: "P14", maxScore: 10, isBonus: true }],
        };
        const p = buildGraderPrompts(ctx, routing, null);
        expect(p.user).toContain('- "P14" (puntaje máximo: 10; BONUS: puntos extra que se suman al total, pero no forman parte de los 12 puntos de la prueba)');
        expect(p.user).toContain("entre 0 y 22");
        expect(p.user).toContain("por eso puede pasar de 12");
    });
});

describe("readGraderResponse", () => {
    const criteria = [
        { id: "c1", name: "P1", maxScore: 4 },
        { id: "c2", name: "P2", maxScore: 6 },
    ];
    const wrap = (o: unknown) => "```json\n" + JSON.stringify(o) + "\n```";

    it("lee el desglose por pregunta y acota los puntajes", () => {
        const r = readGraderResponse(wrap({
            puntaje_total: 50,
            razonamiento: "r",
            retroalimentacion_general: "g",
            confianza: 0.9,
            puntajes_por_pregunta: [{ nombre: " p1 ", puntaje: 9, comentario: " bien " }, { nombre: "P2", puntaje: -1 }],
        }), criteria, 10);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.holisticTotalScore).toBe(10);
        expect(r.questionScores).toEqual([
            { criteriaId: "c1", score: 4, comment: "bien" },
            { criteriaId: "c2", score: 0, comment: "" },
        ]);
    });

    it("sin «puntajes_por_pregunta» falla y lo dice (caso Organización Industrial, 03-dic-2026)", () => {
        const r = readGraderResponse(wrap({ puntaje_total: 38.5, razonamiento: "P1: 1/1 ..." }), criteria, 10);
        expect(r).toMatchObject({ ok: false, status: "sin_resultado" });
        if (r.ok) return;
        expect(r.message).toContain("faltó «puntajes_por_pregunta»");
    });

    it("si ningún nombre calza, el mensaje lo distingue", () => {
        const r = readGraderResponse(wrap({ puntaje_total: 3, puntajes_por_pregunta: [{ nombre: "Pregunta 1", puntaje: 3 }] }), criteria, 10);
        expect(r).toMatchObject({ ok: false, status: "sin_resultado" });
        if (r.ok) return;
        expect(r.message).toContain("Ninguna de las 1 preguntas");
    });

    it("una respuesta que no es JSON, o no es un objeto, falla como json_invalido", () => {
        expect(readGraderResponse("no sé", criteria, 10)).toMatchObject({ ok: false, status: "json_invalido" });
        expect(readGraderResponse("[1, 2]", criteria, 10)).toMatchObject({ ok: false, status: "json_invalido" });
    });

    it("sin preguntas en la pauta basta el total", () => {
        const r = readGraderResponse(wrap({ puntaje_total: 7 }), [], 10);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.holisticTotalScore).toBe(7);
        expect(r.questionScores).toEqual([]);
    });
});
