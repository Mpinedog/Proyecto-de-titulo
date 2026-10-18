-- AlterTable
ALTER TABLE "grading_versions" ADD COLUMN     "transcription_used" TEXT;

-- AlterTable
ALTER TABLE "routing_policies" ADD COLUMN     "two_step" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "submissions" ADD COLUMN     "transcribed_at" TIMESTAMP(3),
ADD COLUMN     "transcription" TEXT,
ADD COLUMN     "transcription_file_url" TEXT,
ADD COLUMN     "transcription_model" TEXT;
