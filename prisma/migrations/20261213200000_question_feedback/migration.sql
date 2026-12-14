-- 13-dic-2026: el profesor puede editar el comentario de cada pregunta en la
-- consola de revisión, y la revisión por pregunta se archiva en la versión al
-- volver a corregir. Columnas opcionales: no cambia ningún dato existente.
-- AlterTable
ALTER TABLE "grading_details" ADD COLUMN     "final_feedback" TEXT;

-- AlterTable
ALTER TABLE "grading_version_details" ADD COLUMN     "audited_feedback" TEXT,
ADD COLUMN     "audited_score" DECIMAL(65,30);
