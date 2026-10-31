-- AlterTable
ALTER TABLE "evaluation_traces" ADD COLUMN     "tool_calls" JSONB;

-- AlterTable
ALTER TABLE "routing_policies" ADD COLUMN     "tools" BOOLEAN NOT NULL DEFAULT false;
