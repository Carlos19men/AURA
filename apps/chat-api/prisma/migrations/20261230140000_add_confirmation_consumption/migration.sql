-- AlterEnum
ALTER TYPE "ConfirmationStatus" ADD VALUE IF NOT EXISTS 'CONSUMED';

-- AlterTable
ALTER TABLE "confirmations"
    ADD COLUMN IF NOT EXISTS "consumed_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "consumed_idempotency_key" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "confirmations_user_id_operation_status_idx"
    ON "confirmations"("user_id", "operation", "status");
