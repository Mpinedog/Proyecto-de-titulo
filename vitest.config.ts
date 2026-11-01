import { fileURLToPath } from "url";
import { defineConfig } from "vitest/config";

// 11-oct-2026: tests unitarios de la lógica pura de src/lib (nota, rutas de
// archivos, contraseñas, Router). No tocan la base ni llaman a la IA.
export default defineConfig({
    resolve: {
        alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    test: {
        environment: "node",
        include: ["src/**/*.test.ts"],
        // Scripts locales de benchmark: llaman a APIs pagadas y no deben correr con npm test.
        exclude: ["**/node_modules/**", "src/**/*.tmp.test.ts"],
        env: {
            // El cliente de Prisma se instancia al importar algunos módulos;
            // no se conecta a nada en estos tests.
            DATABASE_URL: "postgresql://test:test@localhost:5432/test",
            DIRECT_URL: "postgresql://test:test@localhost:5432/test",
        },
    },
});
