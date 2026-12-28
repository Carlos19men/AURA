-- AlterEnum
ALTER TYPE "InstitutionalResourceType" ADD VALUE IF NOT EXISTS 'STUDY_ROOM';

-- AlterTable
ALTER TABLE "institutional_resources"
    ADD COLUMN "campus" TEXT NOT NULL DEFAULT 'No especificado',
    ADD COLUMN "capacity" INTEGER,
    ADD COLUMN "capabilities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "conditions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "known_exceptions" JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN "requires_on_site_confirmation" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "source_id" UUID,
    ADD COLUMN "source_title" TEXT NOT NULL DEFAULT 'Sin fuente verificada',
    ADD COLUMN "validation_scope" TEXT NOT NULL DEFAULT 'project_review',
    ADD COLUMN "reviewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "reviewed_by" TEXT,
    ADD COLUMN "valid_from" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "valid_until" DATE;

-- AlterTable
ALTER TABLE "resource_availability"
    ADD COLUMN "time_zone" TEXT NOT NULL DEFAULT 'America/Caracas';

-- CreateIndex
CREATE INDEX "institutional_resources_campus_idx" ON "institutional_resources"("campus");

-- CreateIndex
CREATE INDEX "institutional_resources_source_id_idx" ON "institutional_resources"("source_id");

-- AddForeignKey
ALTER TABLE "institutional_resources"
    ADD CONSTRAINT "institutional_resources_source_id_fkey"
    FOREIGN KEY ("source_id") REFERENCES "academic_sources"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
