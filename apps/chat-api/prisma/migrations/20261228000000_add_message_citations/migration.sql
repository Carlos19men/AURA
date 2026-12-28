-- AlterTable
ALTER TABLE "messages"
ADD COLUMN "answer_status" TEXT,
ADD COLUMN "citations" JSONB,
ADD COLUMN "limitations" JSONB;
