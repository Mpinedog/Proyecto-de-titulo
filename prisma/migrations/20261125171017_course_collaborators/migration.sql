-- CreateTable
CREATE TABLE "course_collaborators" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_collaborators_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "course_collaborators_user_id_idx" ON "course_collaborators"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "course_collaborators_course_id_user_id_key" ON "course_collaborators"("course_id", "user_id");

-- AddForeignKey
ALTER TABLE "course_collaborators" ADD CONSTRAINT "course_collaborators_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_collaborators" ADD CONSTRAINT "course_collaborators_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
