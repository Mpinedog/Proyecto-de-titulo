-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('STUDENT', 'PROFESSOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "GradingStatus" AS ENUM ('PENDING', 'AI_GRADED', 'HUMAN_AUDITED', 'PUBLISHED');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "rut" TEXT,
    "role" "Role" NOT NULL,
    "password" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "correction_limit" INTEGER,
    "max_tokens_per_correction" INTEGER,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courses" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "semester" TEXT NOT NULL,
    "professor_id" TEXT NOT NULL,

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollments" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,

    CONSTRAINT "enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessments" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "max_total_score" DECIMAL(65,30) NOT NULL DEFAULT 100,
    "due_date" TIMESTAMP(3),
    "rubric_file_url" TEXT,
    "ai_temperature" DOUBLE PRECISION,
    "ai_passing_pct" DOUBLE PRECISION,
    "ai_system_prompt" TEXT,
    "ai_extra_context" TEXT,
    "ai_model" TEXT,
    "subject_category" TEXT,
    "subject_category_source" TEXT,
    "subject_category_reason" TEXT,

    CONSTRAINT "assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rubric_criteria" (
    "id" TEXT NOT NULL,
    "assessment_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "max_score" DECIMAL(65,30) NOT NULL,
    "reference_answer" TEXT,

    CONSTRAINT "rubric_criteria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submissions" (
    "id" TEXT NOT NULL,
    "assessment_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "file_url" TEXT,
    "submission_text" TEXT,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gradings" (
    "id" TEXT NOT NULL,
    "submission_id" TEXT NOT NULL,
    "ai_total_score" DECIMAL(65,30) NOT NULL,
    "ai_grade" DECIMAL(65,30),
    "ai_general_feedback" TEXT NOT NULL,
    "final_total_score" DECIMAL(65,30),
    "final_grade" DECIMAL(65,30),
    "final_general_feedback" TEXT,
    "confidence_score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" "GradingStatus" NOT NULL DEFAULT 'AI_GRADED',
    "audited_by" TEXT,

    CONSTRAINT "gradings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grading_details" (
    "id" TEXT NOT NULL,
    "grading_id" TEXT NOT NULL,
    "rubric_criteria_id" TEXT NOT NULL,
    "ai_score" DECIMAL(65,30) NOT NULL,
    "ai_feedback" TEXT NOT NULL,
    "final_score" DECIMAL(65,30),

    CONSTRAINT "grading_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grading_versions" (
    "id" TEXT NOT NULL,
    "grading_id" TEXT NOT NULL,
    "version_number" INTEGER NOT NULL,
    "model_used" TEXT NOT NULL,
    "system_prompt" TEXT,
    "rendered_user_prompt" TEXT,
    "pauta_file_url_used" TEXT,
    "submission_file_url_used" TEXT,
    "audited_total_score" DECIMAL(65,30),
    "audited_grade" DECIMAL(65,30),
    "audited_status" TEXT,
    "audited_by_id" TEXT,
    "subject_category" TEXT,
    "routing_policy_id" TEXT,
    "thinking_mode" TEXT,
    "effort" TEXT,
    "temperature" DOUBLE PRECISION,
    "exam_type" TEXT,
    "extra_context" TEXT,
    "total_score" DECIMAL(65,30) NOT NULL,
    "holistic_total_score" DECIMAL(65,30),
    "total_source" TEXT,
    "grade" DECIMAL(65,30),
    "general_feedback" TEXT NOT NULL,
    "confidence_score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "prompt_tokens" INTEGER NOT NULL DEFAULT 0,
    "completion_tokens" INTEGER NOT NULL DEFAULT 0,
    "execution_time_ms" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grading_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grading_version_details" (
    "id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "rubric_criteria_id" TEXT NOT NULL,
    "score" DECIMAL(65,30) NOT NULL,
    "feedback" TEXT NOT NULL,

    CONSTRAINT "grading_version_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routing_policies" (
    "id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "thinking" TEXT NOT NULL DEFAULT 'off',
    "effort" TEXT,
    "temperature" DOUBLE PRECISION,
    "guidance" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'default',
    "notes" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "routing_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rubric_templates" (
    "id" TEXT NOT NULL,
    "professor_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rubric_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rubric_template_criteria" (
    "id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "max_score" DECIMAL(65,30) NOT NULL,
    "reference_answer" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "rubric_template_criteria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_traces" (
    "id" TEXT NOT NULL,
    "grading_id" TEXT,
    "submission_id" TEXT,
    "assessment_id" TEXT,
    "grading_version_id" TEXT,
    "professor_id" TEXT,
    "agent_role" TEXT NOT NULL,
    "model_used" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "error_message" TEXT,
    "notes" TEXT,
    "temperature" DOUBLE PRECISION,
    "max_tokens" INTEGER,
    "thinking_mode" TEXT,
    "effort" TEXT,
    "routing_policy_id" TEXT,
    "system_prompt" TEXT,
    "user_prompt" TEXT,
    "raw_response" TEXT,
    "chain_of_thought" TEXT,
    "thinking" TEXT,
    "prompt_tokens" INTEGER NOT NULL DEFAULT 0,
    "completion_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_creation_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_read_tokens" INTEGER NOT NULL DEFAULT 0,
    "execution_time_ms" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_traces_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_rut_key" ON "users"("rut");

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_student_id_course_id_key" ON "enrollments"("student_id", "course_id");

-- CreateIndex
CREATE INDEX "assessments_course_id_idx" ON "assessments"("course_id");

-- CreateIndex
CREATE INDEX "rubric_criteria_assessment_id_idx" ON "rubric_criteria"("assessment_id");

-- CreateIndex
CREATE INDEX "submissions_assessment_id_idx" ON "submissions"("assessment_id");

-- CreateIndex
CREATE UNIQUE INDEX "submissions_assessment_id_student_id_key" ON "submissions"("assessment_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "gradings_submission_id_key" ON "gradings"("submission_id");

-- CreateIndex
CREATE INDEX "grading_versions_grading_id_idx" ON "grading_versions"("grading_id");

-- CreateIndex
CREATE UNIQUE INDEX "grading_versions_grading_id_version_number_key" ON "grading_versions"("grading_id", "version_number");

-- CreateIndex
CREATE INDEX "grading_version_details_version_id_idx" ON "grading_version_details"("version_id");

-- CreateIndex
CREATE UNIQUE INDEX "routing_policies_subject_key" ON "routing_policies"("subject");

-- CreateIndex
CREATE INDEX "rubric_templates_professor_id_idx" ON "rubric_templates"("professor_id");

-- CreateIndex
CREATE INDEX "rubric_template_criteria_template_id_idx" ON "rubric_template_criteria"("template_id");

-- CreateIndex
CREATE INDEX "evaluation_traces_grading_id_idx" ON "evaluation_traces"("grading_id");

-- CreateIndex
CREATE INDEX "evaluation_traces_submission_id_idx" ON "evaluation_traces"("submission_id");

-- CreateIndex
CREATE INDEX "evaluation_traces_assessment_id_idx" ON "evaluation_traces"("assessment_id");

-- CreateIndex
CREATE INDEX "evaluation_traces_professor_id_idx" ON "evaluation_traces"("professor_id");

-- CreateIndex
CREATE INDEX "evaluation_traces_created_at_idx" ON "evaluation_traces"("created_at");

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_professor_id_fkey" FOREIGN KEY ("professor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_subject_category_fkey" FOREIGN KEY ("subject_category") REFERENCES "routing_policies"("subject") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rubric_criteria" ADD CONSTRAINT "rubric_criteria_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gradings" ADD CONSTRAINT "gradings_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gradings" ADD CONSTRAINT "gradings_audited_by_fkey" FOREIGN KEY ("audited_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grading_details" ADD CONSTRAINT "grading_details_grading_id_fkey" FOREIGN KEY ("grading_id") REFERENCES "gradings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grading_details" ADD CONSTRAINT "grading_details_rubric_criteria_id_fkey" FOREIGN KEY ("rubric_criteria_id") REFERENCES "rubric_criteria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grading_versions" ADD CONSTRAINT "grading_versions_routing_policy_id_fkey" FOREIGN KEY ("routing_policy_id") REFERENCES "routing_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grading_versions" ADD CONSTRAINT "grading_versions_grading_id_fkey" FOREIGN KEY ("grading_id") REFERENCES "gradings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grading_version_details" ADD CONSTRAINT "grading_version_details_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "grading_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grading_version_details" ADD CONSTRAINT "grading_version_details_rubric_criteria_id_fkey" FOREIGN KEY ("rubric_criteria_id") REFERENCES "rubric_criteria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rubric_templates" ADD CONSTRAINT "rubric_templates_professor_id_fkey" FOREIGN KEY ("professor_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rubric_template_criteria" ADD CONSTRAINT "rubric_template_criteria_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "rubric_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_traces" ADD CONSTRAINT "evaluation_traces_grading_id_fkey" FOREIGN KEY ("grading_id") REFERENCES "gradings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_traces" ADD CONSTRAINT "evaluation_traces_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_traces" ADD CONSTRAINT "evaluation_traces_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_traces" ADD CONSTRAINT "evaluation_traces_professor_id_fkey" FOREIGN KEY ("professor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_traces" ADD CONSTRAINT "evaluation_traces_routing_policy_id_fkey" FOREIGN KEY ("routing_policy_id") REFERENCES "routing_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_traces" ADD CONSTRAINT "evaluation_traces_grading_version_id_fkey" FOREIGN KEY ("grading_version_id") REFERENCES "grading_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

