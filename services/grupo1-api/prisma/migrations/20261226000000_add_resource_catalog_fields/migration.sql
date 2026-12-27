-- AlterEnum
ALTER TYPE "InstitutionalResourceType" ADD VALUE IF NOT EXISTS 'STUDY_ROOM';

-- CreateEnum
CREATE TYPE "ReferenceValidationScope" AS ENUM ('PROJECT_REVIEW', 'INSTITUTIONAL_DOCUMENT');

-- AlterTable
ALTER TABLE "institutional_resources"
    ADD COLUMN "external_id" TEXT,
    ADD COLUMN "campus" TEXT NOT NULL DEFAULT 'Campus principal',
    ADD COLUMN "capacity" INTEGER,
    ADD COLUMN "capabilities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "conditions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "known_exceptions" JSONB NOT NULL DEFAULT '[]'::JSONB,
    ADD COLUMN "requires_on_site_confirmation" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "source_id" UUID,
    ADD COLUMN "source_title" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "validation_scope" "ReferenceValidationScope" NOT NULL DEFAULT 'PROJECT_REVIEW',
    ADD COLUMN "reviewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "reviewed_by" TEXT,
    ADD COLUMN "valid_from" DATE NOT NULL DEFAULT CURRENT_DATE,
    ADD COLUMN "valid_until" DATE;

-- Backfill external_id for any pre-existing rows before enforcing NOT NULL and UNIQUE
UPDATE "institutional_resources"
SET "external_id" = "id"::TEXT
WHERE "external_id" IS NULL;

ALTER TABLE "institutional_resources"
    ALTER COLUMN "external_id" SET NOT NULL,
    ALTER COLUMN "campus" DROP DEFAULT;

-- AlterTable
ALTER TABLE "resource_availability"
    ADD COLUMN "time_zone" TEXT NOT NULL DEFAULT 'America/Caracas';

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
CREATE INDEX "institutional_resources_campus_resource_type_idx" ON "institutional_resources"("campus", "resource_type");

-- CreateIndex
CREATE INDEX "institutional_resources_valid_from_valid_until_idx" ON "institutional_resources"("valid_from", "valid_until");

-- CreateIndex
CREATE INDEX "institutional_resources_source_id_idx" ON "institutional_resources"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "reference_idempotency_keys_idempotency_key_key" ON "reference_idempotency_keys"("idempotency_key");

-- CreateIndex
CREATE INDEX "reference_idempotency_keys_reference_id_idx" ON "reference_idempotency_keys"("reference_id");

-- CreateIndex
CREATE INDEX "reference_idempotency_keys_expires_at_idx" ON "reference_idempotency_keys"("expires_at");

-- AddForeignKey
ALTER TABLE "institutional_resources" ADD CONSTRAINT "institutional_resources_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "academic_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;
