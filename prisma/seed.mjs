import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
    // Limpieza en orden para respetar FK
    await prisma.$transaction([
        prisma.evaluationTrace.deleteMany(),
        prisma.gradingDetail.deleteMany(),
        prisma.grading.deleteMany(),
        prisma.submission.deleteMany(),
        prisma.rubricCriteria.deleteMany(),
        prisma.courseMaterial.deleteMany(),
        prisma.assessment.deleteMany(),
        prisma.enrollment.deleteMany(),
        prisma.course.deleteMany(),
        prisma.user.deleteMany(),
    ]);

    // ── Usuarios ─────────────────────────────────────────────────────────────
    const professor = await prisma.user.create({
        data: {
            name: "María González",
            email: "m.gonzalez@examai.cl",
            role: "PROFESSOR",
        },
    });

    const students = await Promise.all([
        prisma.user.create({ data: { name: "Juan García",   email: "juan.garcia@alumnos.examai.cl",   role: "STUDENT" } }),
        prisma.user.create({ data: { name: "María López",   email: "maria.lopez@alumnos.examai.cl",   role: "STUDENT" } }),
        prisma.user.create({ data: { name: "Carlos Pérez",  email: "carlos.perez@alumnos.examai.cl",  role: "STUDENT" } }),
        prisma.user.create({ data: { name: "Ana Torres",    email: "ana.torres@alumnos.examai.cl",    role: "STUDENT" } }),
        prisma.user.create({ data: { name: "Pedro Rojas",   email: "pedro.rojas@alumnos.examai.cl",   role: "STUDENT" } }),
    ]);

    const [juan, maria, carlos, ana, pedro] = students;

    // ── Cursos ────────────────────────────────────────────────────────────────
    const [filosofia, historia, literatura] = await Promise.all([
        prisma.course.create({ data: { code: "FIL101", name: "Filosofía",  semester: "2025-1", professorId: professor.id } }),
        prisma.course.create({ data: { code: "HST201", name: "Historia",   semester: "2025-1", professorId: professor.id } }),
        prisma.course.create({ data: { code: "LIT301", name: "Literatura", semester: "2025-1", professorId: professor.id } }),
    ]);

    // ── Inscripciones ─────────────────────────────────────────────────────────
    await prisma.enrollment.createMany({
        data: [
            { studentId: juan.id,   courseId: filosofia.id },
            { studentId: ana.id,    courseId: filosofia.id },
            { studentId: maria.id,  courseId: historia.id  },
            { studentId: pedro.id,  courseId: historia.id  },
            { studentId: carlos.id, courseId: literatura.id },
        ],
    });

    // ── Evaluaciones (Assessments) ────────────────────────────────────────────
    const [kant, fenomeno, independencia, sigloXX, analisis] = await Promise.all([
        prisma.assessment.create({ data: { courseId: filosofia.id, title: "Kant y la razón",          maxTotalScore: 100 } }),
        prisma.assessment.create({ data: { courseId: filosofia.id, title: "Fenomenología",             maxTotalScore: 100 } }),
        prisma.assessment.create({ data: { courseId: historia.id,  title: "Independencia de Chile",   maxTotalScore: 100 } }),
        prisma.assessment.create({ data: { courseId: historia.id,  title: "Siglo XX",                 maxTotalScore: 100 } }),
        prisma.assessment.create({ data: { courseId: literatura.id,title: "Análisis de texto",        maxTotalScore: 100 } }),
    ]);

    // ── Rúbricas ─────────────────────────────────────────────────────────────
    const kantCriteria = await Promise.all([
        prisma.rubricCriteria.create({ data: { assessmentId: kant.id, name: "P1 Categorías de Kant", maxScore: 30, description: "Explica las categorías del entendimiento puro." } }),
        prisma.rubricCriteria.create({ data: { assessmentId: kant.id, name: "P2 Imperativo categórico", maxScore: 30, description: "Define y ejemplifica el imperativo categórico." } }),
        prisma.rubricCriteria.create({ data: { assessmentId: kant.id, name: "P3 Silogismos", maxScore: 40, description: "Desarrolla y valida silogismos filosóficos." } }),
    ]);

    const analisisCriteria = await Promise.all([
        prisma.rubricCriteria.create({ data: { assessmentId: analisis.id, name: "P1 Narrador",           maxScore: 33, description: "Identifica el tipo de narrador." } }),
        prisma.rubricCriteria.create({ data: { assessmentId: analisis.id, name: "P2 Figuras literarias", maxScore: 34, description: "Detecta figuras literarias relevantes." } }),
        prisma.rubricCriteria.create({ data: { assessmentId: analisis.id, name: "P3 Contexto",           maxScore: 33, description: "Relaciona el estilo con el contexto histórico." } }),
    ]);

    const indepCriteria = await Promise.all([
        prisma.rubricCriteria.create({ data: { assessmentId: independencia.id, name: "P1 Causas",  maxScore: 35, description: "Explica las causas del proceso independentista." } }),
        prisma.rubricCriteria.create({ data: { assessmentId: independencia.id, name: "P2 Hitos",   maxScore: 35, description: "Relaciona los hitos con el período estudiado." } }),
        prisma.rubricCriteria.create({ data: { assessmentId: independencia.id, name: "P3 Análisis",maxScore: 30, description: "Conclusión con análisis personal." } }),
    ]);

    // ── Submissions ───────────────────────────────────────────────────────────
    const juanSubmission = await prisma.submission.create({
        data: {
            assessmentId: kant.id,
            studentId: juan.id,
            fileUrl: "juan_garcia_filosofia_01.jpg",
            ocrTranscript: "PUNTAJE:85|PORCENTAJE:85|RETROALIMENTACION:Excelente nivel general. Dominio conceptual y buena estructura.|RESP1:Categorías de Kant correctamente explicadas.|SCORE1:25/30|RESP2:Imperativo categórico bien desarrollado.|SCORE2:28/30|RESP3:Silogismos con ejemplos claros.|SCORE3:32/40",
        },
    });

    const mariaSubmission = await prisma.submission.create({
        data: {
            assessmentId: independencia.id,
            studentId: maria.id,
            fileUrl: "maria_lopez_historia_01.jpg",
            ocrTranscript: "PUNTAJE:72|PORCENTAJE:72|RETROALIMENTACION:Buen desarrollo general, con algunos vacíos en la secuencia histórica.",
        },
    });

    const carlosSubmission = await prisma.submission.create({
        data: {
            assessmentId: analisis.id,
            studentId: carlos.id,
            fileUrl: "carlos_perez_literatura_01.jpg",
            ocrTranscript: "PUNTAJE:91|PORCENTAJE:91|RETROALIMENTACION:Muy buen análisis de recursos literarios y tono del texto.",
        },
    });

    await prisma.submission.create({
        data: {
            assessmentId: fenomeno.id,
            studentId: ana.id,
            fileUrl: "ana_torres_filosofia_02.jpg",
            ocrTranscript: "OBSERVACION: archivo recibido para revisión manual.",
        },
    });

    await prisma.submission.create({
        data: {
            assessmentId: sigloXX.id,
            studentId: pedro.id,
            fileUrl: "pedro_rojas_historia_02.jpg",
            ocrTranscript: "OBSERVACION: pendiente de OCR y calificación.",
        },
    });

    // ── Gradings ──────────────────────────────────────────────────────────────
    const juanGrading = await prisma.grading.create({
        data: {
            submissionId: juanSubmission.id,
            aiTotalScore: 85,
            aiGrade: 6.2,
            aiGeneralFeedback: "Excelente nivel general. Dominio conceptual y buena estructura de respuesta.",
            confidenceScore: 0.92,
            status: "AI_GRADED",
        },
    });

    const mariaGrading = await prisma.grading.create({
        data: {
            submissionId: mariaSubmission.id,
            aiTotalScore: 72,
            aiGrade: 5.5,
            aiGeneralFeedback: "Buen desarrollo general, con algunos vacíos en la secuencia histórica.",
            confidenceScore: 0.85,
            status: "AI_GRADED",
        },
    });

    const carlosGrading = await prisma.grading.create({
        data: {
            submissionId: carlosSubmission.id,
            aiTotalScore: 91,
            aiGrade: 6.6,
            aiGeneralFeedback: "Muy buen análisis de recursos literarios y tono del texto.",
            confidenceScore: 0.94,
            status: "PUBLISHED",
        },
    });

    // ── GradingDetails ────────────────────────────────────────────────────────
    await prisma.gradingDetail.createMany({
        data: [
            { gradingId: juanGrading.id,   rubricCriteriaId: kantCriteria[0].id, aiScore: 25, aiFeedback: "Muy buena argumentación sobre las categorías." },
            { gradingId: juanGrading.id,   rubricCriteriaId: kantCriteria[1].id, aiScore: 28, aiFeedback: "Imperativo bien desarrollado con ejemplos." },
            { gradingId: juanGrading.id,   rubricCriteriaId: kantCriteria[2].id, aiScore: 32, aiFeedback: "Falta mayor precisión conceptual en silogismos." },
            { gradingId: mariaGrading.id,  rubricCriteriaId: indepCriteria[0].id, aiScore: 30, aiFeedback: "Buen contexto histórico." },
            { gradingId: mariaGrading.id,  rubricCriteriaId: indepCriteria[1].id, aiScore: 27, aiFeedback: "Hay buena cronología pero faltan fechas." },
            { gradingId: mariaGrading.id,  rubricCriteriaId: indepCriteria[2].id, aiScore: 15, aiFeedback: "Faltan ejemplos más precisos en el análisis." },
            { gradingId: carlosGrading.id, rubricCriteriaId: analisisCriteria[0].id, aiScore: 33, aiFeedback: "Respuesta exacta sobre el narrador." },
            { gradingId: carlosGrading.id, rubricCriteriaId: analisisCriteria[1].id, aiScore: 30, aiFeedback: "Muy buen soporte textual en figuras literarias." },
            { gradingId: carlosGrading.id, rubricCriteriaId: analisisCriteria[2].id, aiScore: 28, aiFeedback: "Análisis sólido del contexto." },
        ],
    });

    console.log(`Seed completado:`);
    console.log(`  ${students.length + 1} usuarios (1 profesor + ${students.length} estudiantes)`);
    console.log(`  3 cursos, 5 assessments, 3 rúbricas con criterios`);
    console.log(`  5 submissions, 3 gradings con detalles`);
}

main()
    .catch((error) => {
        console.error(error);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
