-- CreateTable
CREATE TABLE "quick_grading_sessions" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "pauta_name" TEXT NOT NULL,
    "pauta_file_url" TEXT NOT NULL,
    "criteria" JSONB NOT NULL DEFAULT '[]',
    "subject" TEXT,
    "subject_source" TEXT,
    "subject_reason" TEXT,
    "pauta_model" TEXT,
    "pauta_error" TEXT,
    "pauta_prompt_tokens" INTEGER NOT NULL DEFAULT 0,
    "pauta_completion_tokens" INTEGER NOT NULL DEFAULT 0,
    "pauta_cost_usd" DOUBLE PRECISION,
    "model_override" TEXT,
    "temperature_override" DOUBLE PRECISION,
    "two_step" BOOLEAN,
    "tools" BOOLEAN,
    "passing_pct" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "extra_context" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quick_grading_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quick_grading_files" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "file_url" TEXT NOT NULL,
    "size_bytes" INTEGER,
    "transcription" TEXT,
    "transcription_model" TEXT,
    "transcribed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quick_grading_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quick_grading_runs" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "file_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "error_message" TEXT,
    "total_score" DOUBLE PRECISION,
    "max_score" DOUBLE PRECISION,
    "grade" DOUBLE PRECISION,
    "confidence" DOUBLE PRECISION,
    "total_source" TEXT,
    "general_feedback" TEXT,
    "reasoning" TEXT,
    "question_scores" JSONB NOT NULL DEFAULT '[]',
    "subject" TEXT,
    "model" TEXT,
    "thinking_mode" TEXT,
    "effort" TEXT,
    "temperature" DOUBLE PRECISION,
    "two_step" BOOLEAN NOT NULL DEFAULT false,
    "tools" BOOLEAN NOT NULL DEFAULT false,
    "routing_reasoning" TEXT,
    "transcription_mode" TEXT,
    "ingesta_fallback" TEXT,
    "transcribe_model" TEXT,
    "transcribe_prompt_tokens" INTEGER NOT NULL DEFAULT 0,
    "transcribe_completion_tokens" INTEGER NOT NULL DEFAULT 0,
    "grade_prompt_tokens" INTEGER NOT NULL DEFAULT 0,
    "grade_completion_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DOUBLE PRECISION,
    "seconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "grader_trace_id" TEXT,
    "ingesta_trace_id" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quick_grading_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "quick_grading_files_session_id_idx" ON "quick_grading_files"("session_id");

-- CreateIndex
CREATE INDEX "quick_grading_runs_session_id_idx" ON "quick_grading_runs"("session_id");

-- CreateIndex
CREATE INDEX "quick_grading_runs_file_id_idx" ON "quick_grading_runs"("file_id");

-- AddForeignKey
ALTER TABLE "quick_grading_files" ADD CONSTRAINT "quick_grading_files_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "quick_grading_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quick_grading_runs" ADD CONSTRAINT "quick_grading_runs_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "quick_grading_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quick_grading_runs" ADD CONSTRAINT "quick_grading_runs_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "quick_grading_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

