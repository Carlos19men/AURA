-- CreateEnum
CREATE TYPE "AcademicPeriodStatus" AS ENUM ('PLANNED', 'ACTIVE', 'CLOSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AcademicEventType" AS ENUM ('CLASS', 'EXAM', 'DEADLINE', 'STUDY', 'OTHER');

-- CreateEnum
CREATE TYPE "AcademicEventStatus" AS ENUM ('ACTIVE', 'CANCELLED', 'DRAFT');

-- CreateEnum
CREATE TYPE "InstitutionalResourceType" AS ENUM ('LIBRARY', 'LABORATORY');

-- CreateEnum
CREATE TYPE "InstitutionalResourceStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'REQUIRES_CONFIRMATION');

-- CreateEnum
CREATE TYPE "ResourceAvailabilityStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "AcademicSourceType" AS ENUM ('PDF', 'MANUAL', 'SEED', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "AcademicImportOperationType" AS ENUM ('SCHEDULE_IMPORT', 'ACADEMIC_DATA_IMPORT', 'RESOURCE_IMPORT');

-- CreateEnum
CREATE TYPE "AcademicImportOperationStatus" AS ENUM ('QUEUED', 'PROCESSING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "academic_owners" (
    "id" UUID NOT NULL,
    "external_id" TEXT NOT NULL,
    "display_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "academic_owners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academic_periods" (
    "id" UUID NOT NULL,
    "external_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "status" "AcademicPeriodStatus" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "academic_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courses" (
    "id" UUID NOT NULL,
    "subject_id" TEXT NOT NULL,
    "course_offering_id" TEXT,
    "name" TEXT NOT NULL,
    "section" TEXT,
    "period_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academic_events" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "course_id" UUID,
    "event_type" "AcademicEventType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "location" TEXT,
    "source_id" UUID,
    "status" "AcademicEventStatus" NOT NULL DEFAULT 'ACTIVE',
    "dedupe_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "academic_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "institutional_resources" (
    "id" UUID NOT NULL,
    "resource_type" "InstitutionalResourceType" NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT,
    "status" "InstitutionalResourceStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "institutional_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_availability" (
    "id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "day_of_week" SMALLINT NOT NULL,
    "opens_at" TIME(0) NOT NULL,
    "closes_at" TIME(0) NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_until" DATE,
    "extraordinary_warning" BOOLEAN NOT NULL DEFAULT false,
    "status" "ResourceAvailabilityStatus" NOT NULL DEFAULT 'ACTIVE',
    "source_id" UUID,

    CONSTRAINT "resource_availability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academic_sources" (
    "id" UUID NOT NULL,
    "source_type" "AcademicSourceType" NOT NULL,
    "document_id" TEXT,
    "uploaded_by" TEXT,
    "checksum" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "academic_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_operations" (
    "id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "operation_type" "AcademicImportOperationType" NOT NULL,
    "status" "AcademicImportOperationStatus" NOT NULL DEFAULT 'QUEUED',
    "error_code" TEXT,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "import_operations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "academic_owners_external_id_key" ON "academic_owners"("external_id");

-- CreateIndex
CREATE UNIQUE INDEX "academic_periods_external_id_key" ON "academic_periods"("external_id");

-- CreateIndex
CREATE INDEX "academic_periods_status_idx" ON "academic_periods"("status");

-- CreateIndex
CREATE INDEX "academic_periods_starts_at_ends_at_idx" ON "academic_periods"("starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "courses_owner_id_period_id_idx" ON "courses"("owner_id", "period_id");

-- CreateIndex
CREATE INDEX "courses_period_id_idx" ON "courses"("period_id");

-- CreateIndex
CREATE INDEX "courses_subject_id_idx" ON "courses"("subject_id");

-- CreateIndex
CREATE INDEX "academic_events_owner_id_period_id_idx" ON "academic_events"("owner_id", "period_id");

-- CreateIndex
CREATE INDEX "academic_events_course_id_starts_at_idx" ON "academic_events"("course_id", "starts_at");

-- CreateIndex
CREATE INDEX "academic_events_source_id_idx" ON "academic_events"("source_id");

-- CreateIndex
CREATE INDEX "academic_events_status_idx" ON "academic_events"("status");

-- CreateIndex
CREATE UNIQUE INDEX "academic_events_owner_id_period_id_dedupe_key_key" ON "academic_events"("owner_id", "period_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "institutional_resources_resource_type_status_idx" ON "institutional_resources"("resource_type", "status");

-- CreateIndex
CREATE INDEX "institutional_resources_status_idx" ON "institutional_resources"("status");

-- CreateIndex
CREATE INDEX "resource_availability_resource_id_day_of_week_idx" ON "resource_availability"("resource_id", "day_of_week");

-- CreateIndex
CREATE INDEX "resource_availability_source_id_idx" ON "resource_availability"("source_id");

-- CreateIndex
CREATE INDEX "resource_availability_status_idx" ON "resource_availability"("status");

-- CreateIndex
CREATE UNIQUE INDEX "resource_availability_resource_id_day_of_week_opens_at_clos_key" ON "resource_availability"("resource_id", "day_of_week", "opens_at", "closes_at", "valid_from");

-- CreateIndex
CREATE INDEX "academic_sources_source_type_idx" ON "academic_sources"("source_type");

-- CreateIndex
CREATE INDEX "academic_sources_document_id_idx" ON "academic_sources"("document_id");

-- CreateIndex
CREATE INDEX "import_operations_source_id_idx" ON "import_operations"("source_id");

-- CreateIndex
CREATE INDEX "import_operations_status_idx" ON "import_operations"("status");

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "academic_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "academic_owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_events" ADD CONSTRAINT "academic_events_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "academic_owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_events" ADD CONSTRAINT "academic_events_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "academic_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_events" ADD CONSTRAINT "academic_events_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_events" ADD CONSTRAINT "academic_events_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "academic_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_availability" ADD CONSTRAINT "resource_availability_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "institutional_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_availability" ADD CONSTRAINT "resource_availability_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "academic_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_operations" ADD CONSTRAINT "import_operations_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "academic_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

