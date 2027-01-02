-- CreateEnum
CREATE TYPE "AcademicEvaluationState" AS ENUM ('SCHEDULED', 'CANCELLED');

-- CreateTable
CREATE TABLE "academic_evaluations" (
    "id" UUID NOT NULL,
    "external_id" TEXT NOT NULL,
    "subject_id" TEXT NOT NULL,
    "course_offering_id" TEXT NOT NULL,
    "period_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "due_at" TIMESTAMP(3) NOT NULL,
    "kind" TEXT NOT NULL,
    "weight_percent" DOUBLE PRECISION,
    "state" "AcademicEvaluationState" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "source_id" UUID,
    "source_external_id" TEXT NOT NULL,
    "source_title" TEXT NOT NULL,
    "source_document_id" TEXT,
    "source_version" INTEGER NOT NULL DEFAULT 1,
    "validation_scope" TEXT NOT NULL DEFAULT 'project_review',
    "reviewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by" TEXT NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_until" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "academic_evaluations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academic_date_references" (
    "id" UUID NOT NULL,
    "external_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "start_at" TIMESTAMP(3) NOT NULL,
    "end_at" TIMESTAMP(3) NOT NULL,
    "campus" TEXT NOT NULL,
    "non_teaching" BOOLEAN NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "source_id" UUID,
    "source_external_id" TEXT NOT NULL,
    "source_title" TEXT NOT NULL,
    "source_document_id" TEXT,
    "source_version" INTEGER NOT NULL DEFAULT 1,
    "validation_scope" TEXT NOT NULL DEFAULT 'project_review',
    "reviewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by" TEXT NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_until" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "academic_date_references_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "academic_evaluations_external_id_key" ON "academic_evaluations"("external_id");

-- CreateIndex
CREATE INDEX "academic_evaluations_period_id_subject_id_idx" ON "academic_evaluations"("period_id", "subject_id");

-- CreateIndex
CREATE INDEX "academic_evaluations_course_offering_id_idx" ON "academic_evaluations"("course_offering_id");

-- CreateIndex
CREATE INDEX "academic_evaluations_due_at_idx" ON "academic_evaluations"("due_at");

-- CreateIndex
CREATE INDEX "academic_evaluations_source_id_idx" ON "academic_evaluations"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "academic_date_references_external_id_key" ON "academic_date_references"("external_id");

-- CreateIndex
CREATE INDEX "academic_date_references_campus_start_at_idx" ON "academic_date_references"("campus", "start_at");

-- CreateIndex
CREATE INDEX "academic_date_references_non_teaching_idx" ON "academic_date_references"("non_teaching");

-- CreateIndex
CREATE INDEX "academic_date_references_source_id_idx" ON "academic_date_references"("source_id");

-- AddForeignKey
ALTER TABLE "academic_evaluations" ADD CONSTRAINT "academic_evaluations_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "academic_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_date_references" ADD CONSTRAINT "academic_date_references_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "academic_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;
