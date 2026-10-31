// 11-oct-2026: crea una migración de Prisma con lo que cambió en
// prisma/schema.prisma, SIN tocar ninguna base.
//
//   npm run db:migration -- <nombre>      (ej. npm run db:migration -- login_attempts)
//
// Compara la base apuntada por DIRECT_URL (solo lectura: introspección) contra
// el schema y escribe el SQL en prisma/migrations/<fecha>_<nombre>/migration.sql.
// Revisa el SQL, commitéalo junto con el cambio al schema y aplícalo con
// `npm run db:deploy`.
//
// Por qué no `prisma migrate dev`: si detecta diferencias ofrece BORRAR la base
// (reset). npm run db:migration lo corre contra Supabase (scripts/supabase.mjs).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const name = (process.argv[2] ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
if (!name) {
    console.error("Uso: npm run db:migration -- <nombre>   (ej. npm run db:migration -- login_attempts)");
    process.exit(1);
}

// 31-oct-2026: lo llama scripts/supabase.mjs con las URLs de producción ya cargadas.
if (process.env.EXAMAI_DB_TARGET !== "supabase" && existsSync(".env")) process.loadEnvFile(".env");
const url = process.env.DIRECT_URL;
if (!url) {
    console.error("Falta DIRECT_URL (ver .env.example).");
    process.exit(1);
}

// Se llama al CLI de Prisma con node directo (sin shell): la URL lleva la
// contraseña y caracteres que una shell podría interpretar.
const prismaCli = join("node_modules", "prisma", "build", "index.js");
function prisma(args) {
    return spawnSync(process.execPath, [prismaCli, ...args], { encoding: "utf8" });
}

// 1. La base tiene que estar al día con las migraciones del repo; si no, el
//    diff incluiría cambios que ya están en una migración pendiente.
const status = prisma(["migrate", "status"]);
if (status.status !== 0) {
    console.error(status.stdout + status.stderr);
    console.error("La base tiene migraciones pendientes (o no está inicializada). Corre primero `npm run db:deploy`.");
    process.exit(1);
}

// 2. Diferencia base → schema, como SQL.
const diff = prisma(["migrate", "diff", "--from-url", url, "--to-schema-datamodel", "prisma/schema.prisma", "--script"]);
if (diff.status !== 0) {
    console.error(diff.stderr);
    process.exit(1);
}
const sql = diff.stdout.trim();
if (!sql || sql.includes("This is an empty migration")) {
    console.log("No hay cambios en el schema respecto de la base: no se creó ninguna migración.");
    process.exit(0);
}

const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
const dir = join("prisma", "migrations", `${stamp}_${name}`);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "migration.sql"), sql + "\n", "utf8");
console.log(`Migración creada: ${join(dir, "migration.sql")}\n`);
console.log(sql + "\n");

// 3. Avisar de cambios destructivos: con devel y main compartiendo la base,
//    borrar o renombrar rompe main hasta el merge (ver docs/deploy-vercel.md).
if (/\bDROP\b|\bRENAME\b|ALTER COLUMN .* TYPE|SET NOT NULL/i.test(sql)) {
    console.warn("⚠️  La migración borra, renombra o restringe columnas/tablas. Revisa docs/deploy-vercel.md antes de aplicarla.");
}
console.log("Siguiente paso: revisa el SQL, commitéalo y aplícalo con `npm run db:deploy`.");
