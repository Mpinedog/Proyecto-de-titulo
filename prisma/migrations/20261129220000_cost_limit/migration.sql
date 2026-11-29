-- 29-nov-2026: tope de gasto en IA por profesor (US$). NULL = sin tope.
-- AlterTable
ALTER TABLE "users" ADD COLUMN     "cost_limit_usd" DOUBLE PRECISION;

-- Los profesores que ya existen parten con el mismo tope que los nuevos (US$ 1).
UPDATE "users" SET "cost_limit_usd" = 1 WHERE "role" = 'PROFESSOR';
