-- CreateTable
CREATE TABLE "grading_jobs" (
    "id" TEXT NOT NULL,
    "assessment_id" TEXT NOT NULL,
    "created_by_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'running',
    "passing_percentage" DOUBLE PRECISION NOT NULL,
    "stop_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "grading_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grading_job_items" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "submission_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "grade" DOUBLE PRECISION,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "grading_job_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "grading_jobs_assessment_id_created_at_idx" ON "grading_jobs"("assessment_id", "created_at");

-- CreateIndex
CREATE INDEX "grading_job_items_job_id_status_idx" ON "grading_job_items"("job_id", "status");

-- CreateIndex
CREATE INDEX "grading_job_items_submission_id_idx" ON "grading_job_items"("submission_id");

-- AddForeignKey
ALTER TABLE "grading_jobs" ADD CONSTRAINT "grading_jobs_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grading_job_items" ADD CONSTRAINT "grading_job_items_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "grading_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grading_job_items" ADD CONSTRAINT "grading_job_items_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
