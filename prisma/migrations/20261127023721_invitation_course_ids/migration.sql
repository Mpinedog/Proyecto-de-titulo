-- AlterTable
ALTER TABLE "invitations" ADD COLUMN     "course_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];
