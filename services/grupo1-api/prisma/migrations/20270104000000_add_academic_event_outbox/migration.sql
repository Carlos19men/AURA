-- CreateEnum
CREATE TYPE "AcademicEventOutboxStatus" AS ENUM ('PENDING', 'PUBLISHED', 'FAILED');

-- CreateTable
CREATE TABLE "academic_event_outbox" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "event_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "resource_id" TEXT NOT NULL,
    "resource_version" INTEGER NOT NULL,
    "correlation_id" TEXT NOT NULL,
    "owner_external_id" TEXT,
    "operation_id" TEXT,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "status" "AcademicEventOutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failure_code" TEXT,
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "academic_event_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "academic_event_outbox_sequence_key" ON "academic_event_outbox"("sequence");

-- CreateIndex
CREATE UNIQUE INDEX "academic_event_outbox_event_id_key" ON "academic_event_outbox"("event_id");

-- CreateIndex
CREATE INDEX "academic_event_outbox_status_next_attempt_at_sequence_idx" ON "academic_event_outbox"("status", "next_attempt_at", "sequence");

-- CreateIndex
CREATE INDEX "academic_event_outbox_created_at_idx" ON "academic_event_outbox"("created_at");
