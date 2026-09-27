// Alumnos ficticios para probar la corrección de varios alumnos sin usar datos
// reales. Los nombres, RUT y correos son inventados; los correos usan el
// dominio reservado ".test", así se distinguen de cualquier alumno real.
//
// Uso (desde sa/):
//   npm run db:alumnos-prueba                      # agrega los alumnos al único curso que existe
//   npm run db:alumnos-prueba -- --curso ALGEBR    # a un curso por código (o por id)
//   npm run db:alumnos-prueba -- --borrar          # borra todos los alumnos de prueba y sus entregas
//
// Es idempotente: si un alumno ya existe, solo se asegura de que esté
// matriculado en el curso.
//
// Contraseña de todas las cuentas (para probar la vista del alumno):
// "alumno-prueba-2026". Solo sirve en desarrollo.

import { PrismaClient } from "@prisma/client";
import { randomBytes, scryptSync } from "crypto";

const prisma = new PrismaClient();

const TEST_EMAIL_DOMAIN = "alumnos-prueba.examai.test";
const TEST_PASSWORD = "alumno-prueba-2026";

// Mismo formato que src/lib/password.ts ("scrypt:<saltHex>:<hashHex>").
function hashPassword(plain) {
    const salt = randomBytes(16).toString("hex");
    const hash = scryptSync(plain, salt, 64).toString("hex");
    return `scrypt:${salt}:${hash}`;
}

// Dígito verificador de un RUT chileno (módulo 11).
function rutWithDv(body) {
    let sum = 0;
    let factor = 2;
    for (const digit of String(body).split("").reverse()) {
        sum += Number(digit) * factor;
        factor = factor === 7 ? 2 : factor + 1;
    }
    const rest = 11 - (sum % 11);
    const dv = rest === 11 ? "0" : rest === 10 ? "k" : String(rest);
    return `${body}-${dv}`;
}

// Nombres ficticios. El orden "Nombre Apellido" es el que usa la app para
// reconocer al alumno a partir del nombre del archivo (Ingresar exámenes).
const STUDENTS = [
    "Camila Rojas",
    "Benjamín Soto",
    "Valentina Muñoz",
    "Matías Contreras",
    "Isidora Fuentes",
    "Tomás Araya",
    "Javiera Espinoza",
    "Vicente Tapia",
    "Antonia Reyes",
    "Joaquín Morales",
    "Martina Castillo",
    "Agustín Vergara",
];

function slug(name) {
    return name
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase()
        .replace(/[^a-z]+/g, ".")
        .replace(/^\.|\.$/g, "");
}

async function resolveCourse(arg) {
    if (arg) {
        const course = await prisma.course.findFirst({ where: { OR: [{ id: arg }, { code: arg }] } });
        if (!course) throw new Error(`No existe un curso con id o código "${arg}".`);
        return course;
    }
    const courses = await prisma.course.findMany();
    if (courses.length === 1) return courses[0];
    const list = courses.map((c) => `  ${c.code}  ${c.name}  (${c.id})`).join("\n");
    throw new Error(`Hay ${courses.length} cursos; indica cuál con --curso <código o id>:\n${list}`);
}

async function removeTestStudents() {
    const students = await prisma.user.findMany({
        where: { role: "STUDENT", email: { endsWith: `@${TEST_EMAIL_DOMAIN}` } },
        select: { id: true },
    });
    const ids = students.map((s) => s.id);
    // Las entregas no se borran en cascada con el alumno; sus correcciones sí
    // caen con la entrega (y el registro de ejecuciones se conserva).
    const submissions = await prisma.submission.deleteMany({ where: { studentId: { in: ids } } });
    const users = await prisma.user.deleteMany({ where: { id: { in: ids } } });
    console.log(`Borrados ${users.count} alumnos de prueba y ${submissions.count} entregas suyas.`);
    console.log("Los archivos de esas entregas quedan en el almacenamiento; se borran al borrar la evaluación.");
}

async function addTestStudents(courseArg) {
    const course = await resolveCourse(courseArg);
    const password = hashPassword(TEST_PASSWORD);
    let created = 0;
    let enrolled = 0;

    for (const [i, name] of STUDENTS.entries()) {
        const email = `${slug(name)}@${TEST_EMAIL_DOMAIN}`;
        let student = await prisma.user.findUnique({ where: { email } });
        if (!student) {
            student = await prisma.user.create({
                data: { name, email, rut: rutWithDv(90000001 + i), role: "STUDENT", password },
            });
            created++;
        }
        const existing = await prisma.enrollment.findUnique({
            where: { studentId_courseId: { studentId: student.id, courseId: course.id } },
        });
        if (!existing) {
            await prisma.enrollment.create({ data: { studentId: student.id, courseId: course.id } });
            enrolled++;
        }
    }

    console.log(`Curso: ${course.name} (${course.code})`);
    console.log(`${created} alumnos de prueba creados, ${enrolled} matriculados en el curso (${STUDENTS.length} en total).`);
    console.log(`Para asociarlos automáticamente al subir exámenes, nombra cada archivo como el alumno, p. ej. "${STUDENTS[0]}.pdf".`);
}

const args = process.argv.slice(2);
const courseIndex = args.indexOf("--curso");
const courseArg = courseIndex >= 0 ? args[courseIndex + 1] : undefined;

try {
    if (args.includes("--borrar")) await removeTestStudents();
    else await addTestStudents(courseArg);
} catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
} finally {
    await prisma.$disconnect();
}
