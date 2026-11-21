// 09-nov-2026: experimento de prompts en Antropología Médica (20 exámenes de
// desarrollo, sin nota humana). Diseño 2 × 2 contra la sesión actual como base:
//
//   A  base         guía «General», un paso (sesión ya corrida el 09-nov)
//   B  guía         guía de Antropología (nueva ruta «antropologia»), un paso
//   C  transcripción guía «General», dos pasos con el prompt de transcripción de prosa
//   D  ambos        guía de Antropología, dos pasos con el prompt de transcripción de prosa
//
// El prompt del Grader es el de producción en las cuatro; lo que cambia es la
// guía de la asignatura ({{guia_asignatura}}), que es el mecanismo de la app
// para especializar la corrección (tabla de ruteo). Todo en la base LOCAL.
//
// Fases (EX_FASE):
//   preparar  crea o actualiza la ruta «antropologia» en la tabla local y las
//             sesiones B, C y D copiando la A (misma pauta, preguntas, 60 % y
//             modelo; los mismos archivos de S3, sin volver a subirlos).
//             EX_BASE=<id sesión A>
//   correr    completa EX_RUNS corridas ok por examen en A, B, C y D, con
//             transcripción nueva en cada corrida. EX_BASE, EX_BUDGET_USD.
//   curso     crea el curso «Antropología Médica» con la evaluación, los alumnos
//             (nombres desde EX_NOMBRES, un JSON fuera del repo) y sus entregas,
//             y corrige cada entrega con el flujo de evaluaciones (prepareGrading
//             → runGrading → saveGrading) con la ruta EX_CURSO_RUTA (general o
//             antropologia). EX_BASE, EX_NOMBRES.
//
//   EX_FASE=preparar EX_BASE=<id> npx vitest run --config Model_studie/benchmark/vitest.config.ts experimento_antropologia
//
// Sin nombres ni RUT en este archivo.
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { prisma } from "@/lib/prisma";
import { gradeQuickFile } from "@/lib/quickGradingServer";
import { prepareGrading, runGrading, saveGrading } from "@/lib/gradingService";
import { createPlaceholderStudent } from "@/lib/studentPlaceholder";
import { parseCriteria } from "@/lib/quickGrading";

const env = process.env;
export const SUBJECT = "antropologia";

export const GUIA_ANTROPOLOGIA = `GUÍA DE CORRECCIÓN — ANTROPOLOGÍA MÉDICA (preguntas de desarrollo)
- La pauta es una referencia, no una lista de palabras clave. Evalúa si el alumno responde lo que pide cada parte del enunciado y si entiende el argumento central del autor o de la tesis vista en clases. No exijas los ejemplos, citas ni términos exactos de la pauta: una respuesta correcta, aunque breve, puede tener puntaje completo.
- Usa los puntajes parciales de la pauta para saber qué ideas valen. Si el alumno llega a una idea por otro camino válido o con otras palabras, dale el puntaje.
- Descuenta cuando una parte del enunciado queda sin responder (por ejemplo, la aplicación al caso o la consecuencia para el oficio médico) o cuando una confusión afecta el argumento central: atribuir a un autor la tesis de otro, o confundir conceptos que la pauta distingue (por ejemplo, interioridad y pudor, dignidad ontológica y moral, unidad sustancial y accidental).
- Una imprecisión puntual dentro de una respuesta que en general está bien se señala en el comentario, sin descontar.
- Si la pauta admite respuestas alternativas o un enfoque distinto con un tope de puntaje, respeta ese tope. El puntaje de una pregunta nunca supera su máximo, aunque la pauta asigne más puntos a las ideas que su total.
- Evalúa cada letra (a, b, c) con su propio puntaje. Si el alumno responde una letra dentro de otra, considéralo donde esté, sin contarlo dos veces.
- No premies la extensión ni la redacción por sí mismas: una respuesta larga que repite ideas o se desvía del enunciado no vale más que una breve y precisa.
- Si una parte está en blanco o es ilegible, asígnale 0 y dilo en el comentario; no supongas contenido que no está escrito.
- En cada comentario di qué idea central logró el alumno y qué le faltó, en relación con el criterio de corrección de la pauta.`;

export const TRANSCRIBE_SYSTEM_PROSA = `Eres un transcriptor de exámenes universitarios de desarrollo escritos a mano, con respuestas en prosa en español. Tu única tarea es copiar fielmente lo que escribió el alumno. No corriges, no completas, no resumes y no opinas sobre si está bien o mal.`;

export const TRANSCRIBE_PROMPT_PROSA = `El examen del alumno viene adjunto (PDF escaneado). Las hojas traen impreso el enunciado de cada pregunta y, debajo, la respuesta del alumno escrita a mano. Transcribe solo lo manuscrito, en el orden en que aparece, página por página.

Reglas:
1. Copia exactamente lo que escribió, con sus palabras, su ortografía y su puntuación. No corrijas, no parafrasees ni completes frases incompletas.
2. Antes de cada respuesta escribe la pregunta a la que corresponde según el enunciado impreso sobre ella (por ejemplo "P1 a)"). No copies el enunciado impreso.
3. Si el alumno agrega texto en el margen, entre líneas o con una flecha, insértalo donde indica la flecha o la llamada. Si no se sabe dónde va, cópialo al final de esa respuesta como "[al margen: ...]". Si una respuesta sigue en otra parte de la hoja o en otra página, indícalo con "[continúa en ...]".
4. Lo tachado se omite; anota "[tachado]" en su lugar. Si una palabra no se puede leer, escribe "[ilegible]". Si dudas entre dos lecturas, escribe la más probable seguida de "[dudoso]". No adivines ni completes con lo que "debería" decir.
5. Si una pregunta no tiene respuesta, escribe "[sin respuesta]".
6. No agregues comentarios, resúmenes ni evaluación. Solo la transcripción, en texto plano.
7. No copies el nombre, el RUT, la fecha ni otros datos personales del encabezado: en su lugar escribe "[encabezado omitido]". Si una página solo trae instrucciones impresas, escribe "[instrucciones, sin respuestas]".

Empieza cada página con una línea "=== Página N ===".`;

const VARIANTES = [
    { key: "B", title: "guía Antropología, un paso", subject: SUBJECT, twoStep: false },
    { key: "C", title: "guía General, dos pasos (transcripción de prosa)", subject: "general", twoStep: true },
    { key: "D", title: "guía Antropología, dos pasos (transcripción de prosa)", subject: SUBJECT, twoStep: true },
] as const;

function localOnly() {
    if (!/localhost|127\.0\.0\.1/.test(env.DATABASE_URL ?? "")) throw new Error("Solo contra la base local");
}

/** Sesiones del experimento: la base y las que se copiaron de ella (por título). */
async function sesiones(baseId: string) {
    const base = await prisma.quickGradingSession.findUniqueOrThrow({ where: { id: baseId } });
    const otras = await prisma.quickGradingSession.findMany({ where: { title: { startsWith: `${base.title} — ` } }, orderBy: { title: "asc" } });
    return [base, ...otras];
}

test("experimento antropología", { timeout: 3 * 60 * 60 * 1000 }, async () => {
    const fase = env.EX_FASE, baseId = env.EX_BASE;
    if (!fase) return;
    if (!baseId) throw new Error("Falta EX_BASE (id de la sesión base)");
    localOnly();
    const base = await prisma.quickGradingSession.findUniqueOrThrow({ where: { id: baseId }, include: { files: { orderBy: { name: "asc" } } } });
    const general = await prisma.routingPolicy.findUniqueOrThrow({ where: { subject: "general" } });

    if (fase === "preparar") {
        const data = {
            label: "Antropología Médica",
            model: base.modelOverride ?? general.model,
            thinking: "off",
            effort: null,
            temperature: general.temperature,
            guidance: GUIA_ANTROPOLOGIA,
            twoStep: false,
            tools: false,
            source: "manual",
            notes: "09-nov-2026: experimento de prompts (Model_studie/benchmark/experimento_antropologia.tmp.test.ts). Solo en la base local.",
        };
        await prisma.routingPolicy.upsert({ where: { subject: SUBJECT }, update: data, create: { subject: SUBJECT, ...data } });
        console.log(`ruta «${SUBJECT}» lista en la tabla local (${data.model})`);
        const { id: _i, createdAt: _c, updatedAt: _u, criteria, files, ...rest } = base;
        for (const v of VARIANTES) {
            const title = `${base.title} — ${v.key}: ${v.title}`;
            let s = await prisma.quickGradingSession.findFirst({ where: { title } });
            if (!s) {
                s = await prisma.quickGradingSession.create({
                    data: {
                        ...rest,
                        title,
                        criteria: criteria as object,
                        subject: v.subject,
                        subjectSource: "profesor",
                        twoStep: v.twoStep,
                        transcribeSystem: v.twoStep ? TRANSCRIBE_SYSTEM_PROSA : null,
                        transcribePrompt: v.twoStep ? TRANSCRIBE_PROMPT_PROSA : null,
                    },
                });
                await prisma.quickGradingFile.createMany({
                    data: files.map((f) => ({ sessionId: s!.id, name: f.name, fileUrl: f.fileUrl, sizeBytes: f.sizeBytes })),
                });
            }
            console.log(`sesión ${v.key}: ${s.id}`);
        }
    }

    if (fase === "correr") {
        const runs = Number(env.EX_RUNS ?? 3), budget = Number(env.EX_BUDGET_USD ?? 6);
        let cost = 0;
        const todas = await sesiones(baseId);
        // Por examen y no por sesión: si el tope corta, las cuatro variantes quedan parejas.
        for (let k = 1; k <= runs; k++) {
            for (const s of todas) {
                const files = await prisma.quickGradingFile.findMany({ where: { sessionId: s.id }, orderBy: { name: "asc" } });
                for (const f of files) {
                    // EX_SOLO=ANT3_01.pdf: solo ese examen (prueba antes de la corrida completa).
                    if (env.EX_SOLO && f.name !== env.EX_SOLO) continue;
                    if (env.EX_VARIANTES && !env.EX_VARIANTES.includes(s.id === baseId ? "A" : s.title.split(" — ")[1]?.[0] ?? "?")) continue;
                    const ok = await prisma.quickGradingRun.count({ where: { fileId: f.id, status: "ok" } });
                    if (ok >= k) continue;
                    if (cost >= budget) {
                        console.log(`tope de US$ ${budget}: se detiene (retomar con el mismo comando)`);
                        await prisma.$disconnect();
                        return;
                    }
                    const run = await gradeQuickFile(s.id, f.id, { retranscribe: true }, s.createdById!);
                    cost += run.costUsd ?? 0;
                    const tag = s.id === baseId ? "A" : s.title.split(" — ")[1]?.[0];
                    console.log(`${tag} corrida ${k} ${f.name}: ${run.status === "ok" ? `nota ${run.grade}` : `falla — ${run.errorMessage}`} (US$ ${(run.costUsd ?? 0).toFixed(4)}, acumulado ${cost.toFixed(2)})`);
                    if (run.status !== "ok" && /tope de gasto|saldo|clave/.test(run.errorMessage ?? "")) throw new Error(run.errorMessage!);
                }
            }
        }
        console.log(`listo: US$ ${cost.toFixed(3)}`);
    }

    if (fase === "curso") {
        const nombres: Record<string, { nombre: string }> = JSON.parse(readFileSync(env.EX_NOMBRES!, "utf8"));
        const ruta = env.EX_CURSO_RUTA ?? "general";
        const admin = await prisma.user.findUniqueOrThrow({ where: { id: base.createdById! } });
        let course = await prisma.course.findFirst({ where: { code: "ANT-MED", semester: "2026-2" } });
        if (!course) {
            course = await prisma.course.create({ data: { code: "ANT-MED", name: "Antropología Médica", semester: "2026-2", professorId: admin.id } });
        }
        const title = "Prueba de Antropología Médica (lote 3 de 3)";
        let a = await prisma.assessment.findFirst({ where: { courseId: course.id, title } });
        const criteria = parseCriteria(base.criteria);
        if (!a) {
            a = await prisma.assessment.create({
                data: {
                    courseId: course.id,
                    title,
                    description: "Escuela de Medicina, 1.er año 2026. 4 preguntas de desarrollo, 45 puntos.",
                    maxTotalScore: criteria.reduce((n, c) => n + c.maxScore, 0),
                    rubricFileUrl: base.pautaFileUrl,
                    aiPassingPct: base.passingPct,
                    aiModel: base.modelOverride,
                    subjectCategory: ruta,
                    subjectCategorySource: "profesor",
                    subjectCategoryReason: "Fijada para el experimento del 09-nov-2026.",
                    rubricCriteria: {
                        create: criteria.map((c) => ({ name: c.name, description: c.description, maxScore: c.maxScore, referenceAnswer: c.referenceAnswer })),
                    },
                },
            });
        } else if (a.subjectCategory !== ruta) {
            a = await prisma.assessment.update({ where: { id: a.id }, data: { subjectCategory: ruta, subjectCategorySource: "profesor" } });
        }
        console.log(`curso ${course.id}, evaluación ${a.id} (ruta ${ruta})`);
        for (const f of base.files) {
            const code = f.name.replace(/\.pdf$/i, "");
            const nombre = nombres[code]?.nombre;
            if (!nombre) throw new Error(`Sin nombre para ${code}`);
            let sub = await prisma.submission.findFirst({ where: { assessmentId: a.id, fileUrl: f.fileUrl } });
            if (!sub) {
                const courseId = course.id;
                const studentId = await prisma.$transaction((tx) => createPlaceholderStudent(tx, courseId, nombre));
                sub = await prisma.submission.create({ data: { assessmentId: a.id, studentId, fileUrl: f.fileUrl } });
            }
            if (env.EX_CURSO_CORREGIR === "0") continue;
            const graded = await prisma.grading.findUnique({ where: { submissionId: sub.id } });
            if (graded && env.EX_CURSO_REPETIR !== "1") continue;
            const started = Date.now();
            const prepared = await prepareGrading(a.id, sub.id);
            const result = await runGrading(prepared, { passingPercentage: base.passingPct });
            await saveGrading(prepared, result, Date.now() - started);
            console.log(`${code}: nota ${result.nota} (${result.totalScore}/${result.maxScore})`);
        }
        console.log("curso listo (costo en el registro de ejecuciones)");
    }
    await prisma.$disconnect();
});
