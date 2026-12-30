-- AlterTable
ALTER TABLE "institutional_resources" ADD COLUMN "external_id" TEXT;

-- CreateTable
CREATE TABLE "reference_idempotency_keys" (
    "id" UUID NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "reference_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "response_version" INTEGER NOT NULL,
    "response_updated_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reference_idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "institutional_resources_external_id_key" ON "institutional_resources"("external_id");

-- CreateIndex
CREATE UNIQUE INDEX "reference_idempotency_keys_idempotency_key_key" ON "reference_idempotency_keys"("idempotency_key");

-- CreateIndex
CREATE INDEX "reference_idempotency_keys_reference_id_idx" ON "reference_idempotency_keys"("reference_id");

-- CreateIndex
CREATE INDEX "reference_idempotency_keys_expires_at_idx" ON "reference_idempotency_keys"("expires_at");
