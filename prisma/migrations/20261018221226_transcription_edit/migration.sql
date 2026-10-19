-- AlterTable
ALTER TABLE "grading_versions" ADD COLUMN     "transcription_edited" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "submissions" ADD COLUMN     "transcription_edited_at" TIMESTAMP(3),
ADD COLUMN     "transcription_edited_by_id" TEXT;
