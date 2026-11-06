-- CreateTable
CREATE TABLE "transcription_lab_files" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "file_url" TEXT NOT NULL,
    "size_bytes" INTEGER,
    "kind" TEXT NOT NULL DEFAULT 'examen',
    "reference_text" TEXT,
    "expected_values" TEXT,
    "source_submission_id" TEXT,
    "uploaded_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transcription_lab_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transcription_lab_experiments" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "notes" TEXT,
    "model" TEXT NOT NULL,
    "system" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "temperature" DOUBLE PRECISION,
    "max_tokens" INTEGER NOT NULL,
    "high_resolution" BOOLEAN NOT NULL,
    "minimal_thinking" BOOLEAN NOT NULL,
    "runs_per_file" INTEGER NOT NULL,
    "pauta_file_id" TEXT,
    "prompt_is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transcription_lab_experiments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transcription_lab_runs" (
    "id" TEXT NOT NULL,
    "experiment_id" TEXT NOT NULL,
    "file_id" TEXT,
    "file_name" TEXT NOT NULL,
    "run_index" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "error_message" TEXT,
    "text" TEXT,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "model_used" TEXT,
    "trace_id" TEXT,
    "prompt_tokens" INTEGER NOT NULL DEFAULT 0,
    "completion_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_read_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DOUBLE PRECISION,
    "seconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transcription_lab_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "transcription_lab_runs_experiment_id_idx" ON "transcription_lab_runs"("experiment_id");

-- CreateIndex
CREATE INDEX "transcription_lab_runs_file_id_idx" ON "transcription_lab_runs"("file_id");

-- AddForeignKey
ALTER TABLE "transcription_lab_runs" ADD CONSTRAINT "transcription_lab_runs_experiment_id_fkey" FOREIGN KEY ("experiment_id") REFERENCES "transcription_lab_experiments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transcription_lab_runs" ADD CONSTRAINT "transcription_lab_runs_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "transcription_lab_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

