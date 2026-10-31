// 11-oct-2026: respaldo de la base de Supabase en un archivo .sql local.
//
//   npm run db:backup
//
// El plan Free de Supabase no hace respaldos automáticos: la documentación
// recomienda exportar los datos uno mismo. Este script corre pg_dump dentro de
// Docker (con la misma versión mayor de Postgres que el servidor, que es lo que
// pg_dump exige) y deja backups/<fecha>.sql con el schema public completo.
//
// ⚠️ El archivo trae los datos reales (nombres, RUT, notas). backups/ está en
// .gitignore: no lo subas a ningún lado ni lo compartas.
//
// Restaurar en una base vacía:  psql "<url de la base destino>" -f backups/<archivo>.sql
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { PrismaClient } from "@prisma/client";

// 31-oct-2026: lo llama scripts/supabase.mjs con las URLs de producción ya cargadas.
if (process.env.EXAMAI_DB_TARGET !== "supabase" && existsSync(".env")) process.loadEnvFile(".env");
const url = process.env.DIRECT_URL;
if (!url) {
    console.error("Falta DIRECT_URL (ver .env.example): el respaldo usa la conexión en modo sesión.");
    process.exit(1);
}

// Versión del servidor, para usar el pg_dump que corresponde.
const prisma = new PrismaClient({ datasourceUrl: url });
let major;
try {
    const [row] = await prisma.$queryRawUnsafe("SHOW server_version_num");
    major = Math.floor(Number(row.server_version_num) / 10000);
} finally {
    await prisma.$disconnect();
}
if (!Number.isInteger(major) || major < 12) {
    console.error("No se pudo determinar la versión de Postgres del servidor.");
    process.exit(1);
}

const dir = resolve("backups");
mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const file = `examai-${stamp}.sql`;

console.log(`Respaldando con pg_dump ${major} (Docker) → backups/${file} ...`);
// La URL se pasa como variable de entorno al contenedor, no en la línea de
// comandos, para que la contraseña no quede visible en la lista de procesos.
const result = spawnSync(
    "docker",
    [
        "run", "--rm",
        "-e", "PG_URL",
        "-v", `${dir}:/backups`,
        `postgres:${major}-alpine`,
        "sh", "-c",
        `pg_dump "$PG_URL" --schema=public --no-owner --no-privileges --file=/backups/${file}`,
    ],
    { stdio: "inherit", env: { ...process.env, PG_URL: url } },
);
if (result.error) {
    console.error("No se pudo ejecutar Docker. ¿Está abierto Docker Desktop?", result.error.message);
    process.exit(1);
}
if (result.status !== 0) process.exit(result.status ?? 1);

const size = statSync(join(dir, file)).size;
console.log(`Listo: backups/${file} (${(size / 1024).toFixed(1)} KB).`);
