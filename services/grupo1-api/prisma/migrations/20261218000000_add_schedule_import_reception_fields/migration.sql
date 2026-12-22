-- AlterTable
ALTER TABLE "import_operations"
    ADD COLUMN "owner_id" UUID,
    ADD COLUMN "period_id" UUID,
    ADD COLUMN "purpose" TEXT,
    ADD COLUMN "declared_format" TEXT,
    ADD COLUMN "idempotency_key" TEXT,
    ADD COLUMN "request_id" TEXT,
    ADD COLUMN "metadata" JSONB;

-- CreateIndex
CREATE UNIQUE INDEX "import_operations_idempotency_key_key" ON "import_operations"("idempotency_key");

-- CreateIndex
CREATE INDEX "import_operations_owner_id_period_id_idx" ON "import_operations"("owner_id", "period_id");

-- CreateIndex
CREATE INDEX "import_operations_period_id_idx" ON "import_operations"("period_id");

-- AddForeignKey
ALTER TABLE "import_operations" ADD CONSTRAINT "import_operations_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "academic_owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_operations" ADD CONSTRAINT "import_operations_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "academic_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
