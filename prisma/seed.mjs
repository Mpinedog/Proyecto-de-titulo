import { PrismaClient } from "@prisma/client";
import { randomBytes, scryptSync } from "crypto";

const prisma = new PrismaClient();

// 21-sep-2026: mismo esquema de hash que src/lib/password.ts (scrypt +
// salt, formato "scrypt:<saltHex>:<hashHex>") — reimplementado acá porque
// este script corre con `node prisma/seed.mjs` fuera de Next.js/TS, así
// que no puede importar directo desde src/. Si el formato de
// src/lib/password.ts cambia alguna vez, hay que actualizar esto también.
function hashPassword(plain) {
    const salt = randomBytes(16).toString("hex");
    const hash = scryptSync(plain, salt, 64).toString("hex");
    return `scrypt:${salt}:${hash}`;
}

// 10-sep-2026: este script dejó de sembrar mock data (cursos, alumnos,
// evaluaciones, entregas ni gradings de ejemplo). Ahora solo deja la base de
// datos limpia para probar los flujos reales de la app de punta a punta, con
// un único usuario ya creado: el ADMIN.
//
// Si ya existe un usuario ADMIN, se preserva tal cual está (mismo email,
// misma contraseña) — "las credenciales de ahora" no se tocan. Si no existe
// ninguno todavía, se crea uno nuevo con la contraseña default "demo1234"
// (hasheada, ver hashPassword() arriba), pensada para cambiarla antes de
// cualquier uso real.
async function main() {
    const existingAdmins = await prisma.user.findMany({
        where: { role: "ADMIN" },
        select: { id: true, email: true },
    });

    // Limpieza completa en orden que respeta las FK. No se toca la tabla
    // `users` acá directamente: los ADMIN se preservan, el resto de usuarios
    // (profesores/alumnos de prueba) se borra en el último paso.
    await prisma.$transaction([
        prisma.gradingVersionDetail.deleteMany(),
        prisma.gradingVersion.deleteMany(),
        prisma.evaluationTrace.deleteMany(),
        prisma.gradingDetail.deleteMany(),
        prisma.grading.deleteMany(),
        prisma.submission.deleteMany(),
        prisma.rubricCriteria.deleteMany(),
        prisma.courseMaterial.deleteMany(),
        prisma.assessment.deleteMany(),
        prisma.enrollment.deleteMany(),
        prisma.course.deleteMany(),
        prisma.rubricTemplateCriteria.deleteMany(),
        prisma.rubricTemplate.deleteMany(),
        prisma.user.deleteMany({ where: { role: { not: "ADMIN" } } }),
    ]);

    if (existingAdmins.length === 0) {
        const admin = await prisma.user.create({
            data: {
                name: "Administrador",
                email: "admin@examai.cl",
                role: "ADMIN",
                // 21-sep-2026: contraseña default hasheada explícitamente
                // acá (ya no existe un @default en el schema — password es
                // obligatorio en User.create desde que se agregó hashing).
                password: hashPassword("demo1234"),
            },
        });
        console.log("Base de datos limpia (sin mock data).");
        console.log(`No había ningún usuario ADMIN — se creó uno nuevo:`);
        console.log(`  ${admin.email} / demo1234 (cámbiala antes de usar datos reales)`);
    } else {
        console.log("Base de datos limpia (sin mock data).");
        console.log("Usuario(s) ADMIN preservados con sus credenciales actuales:");
        for (const admin of existingAdmins) console.log(`  ${admin.email}`);
    }

    console.log("0 cursos, 0 evaluaciones, 0 entregas, 0 profesores/alumnos de prueba.");
}

main()
    .catch((error) => {
        console.error(error);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
