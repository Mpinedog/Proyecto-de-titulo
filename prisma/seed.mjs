import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const courses = [
    {
        name: "Filosofia",
        evaluations: [
            { name: "Evaluacion 1 - Kant y la razon" },
            { name: "Evaluacion 2 - Fenomenologia" },
        ],
    },
    {
        name: "Historia",
        evaluations: [
            { name: "Evaluacion 1 - Independencia de Chile" },
            { name: "Evaluacion 2 - Siglo XX" },
        ],
    },
    {
        name: "Literatura",
        evaluations: [
            { name: "Evaluacion 1 - Analisis de texto" },
        ],
    },
];

const now = new Date();

const records = [
    {
        courseName: "Filosofia",
        evaluationName: "Evaluacion 1 - Kant y la razon",
        apellido: "Garcia",
        nombre: "Juan",
        fileName: "juan_garcia_filosofia_01.jpg",
        createdAt: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 25, 0),
        textoExtraido:
            "PUNTAJE:85|PORCENTAJE:85|RETROALIMENTACION:Excelente nivel general. Hay dominio conceptual y buena estructura de respuesta.|RESP1:Respuesta sobre categorias de Kant correctamente explicada.|SCORE1:10/10|STATUS1:Correcta|FEEDBACK1:Muy buena argumentacion.|RESP2:Respuesta sobre fenomenologia bien desarrollada.|SCORE2:9/10|STATUS2:Correcta|FEEDBACK2:Bien desarrollada.|RESP3:Respuesta sobre silogismos con ejemplos claros.|SCORE3:6/10|STATUS3:Parcial|FEEDBACK3:Falta mayor precision conceptual.",
    },
    {
        courseName: "Historia",
        evaluationName: "Evaluacion 1 - Independencia de Chile",
        apellido: "Lopez",
        nombre: "Maria",
        fileName: "maria_lopez_historia_01.jpg",
        createdAt: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 11, 0),
        textoExtraido:
            "PUNTAJE:72|PORCENTAJE:72|RETROALIMENTACION:Buen desarrollo general, con algunos vacios en la secuencia historica.|RESP1:Explica las causas del proceso independentista.|SCORE1:9/10|STATUS1:Correcta|FEEDBACK1:Buen contexto historico.|RESP2:Relaciona hitos con el periodo estudiado.|SCORE2:8/10|STATUS2:Correcta|FEEDBACK2:Hay buena cronologia.|RESP3:Concluye con un analisis personal.|SCORE3:4/10|STATUS3:Parcial|FEEDBACK3:Faltan ejemplos mas precisos.",
    },
    {
        courseName: "Literatura",
        evaluationName: "Evaluacion 1 - Analisis de texto",
        apellido: "Perez",
        nombre: "Carlos",
        fileName: "carlos_perez_literatura_01.jpg",
        createdAt: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 58, 0),
        textoExtraido:
            "PUNTAJE:91|PORCENTAJE:91|RETROALIMENTACION:Muy buen analisis de recursos literarios y tono del texto.|RESP1:Identifica con precision el narrador.|SCORE1:10/10|STATUS1:Correcta|FEEDBACK1:Respuesta exacta.|RESP2:Detecta figuras literarias relevantes.|SCORE2:9/10|STATUS2:Correcta|FEEDBACK2:Muy buen soporte textual.|RESP3:Relaciona el estilo con el contexto.|SCORE3:8/10|STATUS3:Correcta|FEEDBACK3:Analisis solido.",
    },
    {
        courseName: "Filosofia",
        evaluationName: "Evaluacion 2 - Fenomenologia",
        apellido: "Torres",
        nombre: "Ana",
        fileName: "ana_torres_filosofia_02.jpg",
        createdAt: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 35, 0),
        textoExtraido: "OBSERVACION: archivo recibido para revision manual.",
    },
    {
        courseName: "Historia",
        evaluationName: "Evaluacion 2 - Siglo XX",
        apellido: "Rojas",
        nombre: "Pedro",
        fileName: "pedro_rojas_historia_02.jpg",
        createdAt: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 12, 0),
        textoExtraido: "OBSERVACION: pendiente de OCR y calificacion.",
    },
];

async function main() {
    await prisma.$transaction([
        prisma.ocrRecord.deleteMany(),
        prisma.evaluation.deleteMany(),
        prisma.course.deleteMany(),
    ]);

    const courseMap = new Map();
    const evaluationMap = new Map();

    for (const course of courses) {
        const createdCourse = await prisma.course.create({
            data: {
                name: course.name,
            },
        });

        courseMap.set(course.name, createdCourse.id);

        for (const evaluation of course.evaluations) {
            const createdEvaluation = await prisma.evaluation.create({
                data: {
                    courseId: createdCourse.id,
                    name: evaluation.name,
                },
            });

            evaluationMap.set(evaluation.name, createdEvaluation.id);
        }
    }

    for (const record of records) {
        const courseId = courseMap.get(record.courseName);
        const evaluationId = evaluationMap.get(record.evaluationName);

        if (!courseId || !evaluationId) {
            throw new Error(`No se encontro curso o evaluacion para ${record.fileName}`);
        }

        await prisma.ocrRecord.create({
            data: {
                courseId,
                evaluationId,
                apellido: record.apellido,
                nombre: record.nombre,
                fileName: record.fileName,
                textoExtraido: record.textoExtraido,
                createdAt: record.createdAt,
            },
        });
    }

    console.log(`Seed completado: ${courses.length} cursos, ${evaluationMap.size} evaluaciones y ${records.length} registros.`);
}

main()
    .catch((error) => {
        console.error(error);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });