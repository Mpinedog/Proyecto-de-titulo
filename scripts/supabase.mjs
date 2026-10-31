// 31-oct-2026: corre un comando contra la base de PRODUCCIÓN (Supabase).
//
//   node scripts/supabase.mjs <comando> [args...]
//
// El .env local apunta al Postgres de Docker; las URLs de Supabase viven en
// .env.supabase (fuera de git, ver .env.example). Este script las carga encima
// del entorno y marca EXAMAI_DB_TARGET=supabase para que backup-db.mjs y
// new-migration.mjs no las pisen con las del .env. Lo usan los comandos
// npm run db:backup, db:migration y db:deploy:prod.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const FILE = ".env.supabase";
if (!existsSync(FILE)) {
    console.error(`Falta ${FILE} con DATABASE_URL y DIRECT_URL de Supabase (ver .env.example).`);
    process.exit(1);
}
const vars = parseEnv(readFileSync(FILE, "utf8"));
if (!vars.DATABASE_URL || !vars.DIRECT_URL) {
    console.error(`${FILE} debe definir DATABASE_URL y DIRECT_URL.`);
    process.exit(1);
}
const [cmd, ...args] = process.argv.slice(2);
if (!cmd) {
    console.error("Uso: node scripts/supabase.mjs <comando> [args...]");
    process.exit(1);
}
console.error("→ Base de datos: Supabase (PRODUCCIÓN)");
const result = spawnSync(cmd === "node" ? process.execPath : cmd, args, {
    stdio: "inherit",
    env: { ...process.env, ...vars, EXAMAI_DB_TARGET: "supabase" },
});
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
