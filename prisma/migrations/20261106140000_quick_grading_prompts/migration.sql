-- AlterTable
ALTER TABLE "quick_grading_sessions" ADD COLUMN     "grader_instructions" TEXT,
ADD COLUMN     "grader_system" TEXT,
ADD COLUMN     "transcribe_model_override" TEXT,
ADD COLUMN     "transcribe_prompt" TEXT,
ADD COLUMN     "transcribe_system" TEXT;

-- AlterTable
ALTER TABLE "quick_grading_runs" ADD COLUMN     "grader_prompt_label" TEXT,
ADD COLUMN     "system_prompt_used" TEXT,
ADD COLUMN     "transcribe_prompt_label" TEXT,
ADD COLUMN     "user_prompt_used" TEXT;

-- CreateTable
CREATE TABLE "prompt_templates" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "system" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "notes" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prompt_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "prompt_templates_kind_idx" ON "prompt_templates"("kind");

