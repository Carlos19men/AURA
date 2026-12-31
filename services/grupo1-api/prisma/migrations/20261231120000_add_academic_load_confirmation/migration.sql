-- CreateEnum
CREATE TYPE "AcademicLoadStatus" AS ENUM ('ACTIVE', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "AcademicClassModality" AS ENUM ('IN_PERSON', 'ONLINE', 'HYBRID', 'UNKNOWN');

-- CreateTable
CREATE TABLE "academic_loads" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "import_operation_id" UUID,
    "version" INTEGER NOT NULL,
    "status" "AcademicLoadStatus" NOT NULL DEFAULT 'ACTIVE',
    "confirmed_at" TIMESTAMP(3) NOT NULL,
    "superseded_at" TIMESTAMP(3),
    "superseded_by_load_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "academic_loads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academic_load_classes" (
    "id" UUID NOT NULL,
    "load_id" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "subject_id" TEXT NOT NULL,
    "course_offering_id" TEXT,
    "title" TEXT NOT NULL,
    "day_of_week" SMALLINT NOT NULL,
    "start_local_time" TEXT NOT NULL,
    "end_local_time" TEXT NOT NULL,
    "time_zone" TEXT NOT NULL DEFAULT 'America/Caracas',
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "room" TEXT,
    "teacher" TEXT,
    "modality" "AcademicClassModality" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "academic_load_classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_confirmation_idempotency_keys" (
    "id" UUID NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "import_operation_id" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "load_id" UUID NOT NULL,
    "period_external_id" TEXT NOT NULL,
    "response_version" INTEGER NOT NULL,
    "response_confirmed_at" TIMESTAMP(3) NOT NULL,
    "replaced_previous_version" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "schedule_confirmation_idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "academic_loads_import_operation_id_key" ON "academic_loads"("import_operation_id");

-- CreateIndex
CREATE INDEX "academic_loads_owner_id_period_id_status_idx" ON "academic_loads"("owner_id", "period_id", "status");

-- CreateIndex
CREATE INDEX "academic_loads_source_id_idx" ON "academic_loads"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "academic_loads_owner_id_period_id_version_key" ON "academic_loads"("owner_id", "period_id", "version");

-- CreateIndex
CREATE INDEX "academic_load_classes_load_id_day_of_week_idx" ON "academic_load_classes"("load_id", "day_of_week");

-- CreateIndex
CREATE INDEX "academic_load_classes_subject_id_idx" ON "academic_load_classes"("subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "academic_load_classes_load_id_ordinal_key" ON "academic_load_classes"("load_id", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_confirmation_idempotency_keys_idempotency_key_key" ON "schedule_confirmation_idempotency_keys"("idempotency_key");

-- CreateIndex
CREATE INDEX "schedule_confirmation_idempotency_keys_import_operation_id_idx" ON "schedule_confirmation_idempotency_keys"("import_operation_id");

-- CreateIndex
CREATE INDEX "schedule_confirmation_idempotency_keys_expires_at_idx" ON "schedule_confirmation_idempotency_keys"("expires_at");

-- AddForeignKey
ALTER TABLE "academic_loads" ADD CONSTRAINT "academic_loads_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "academic_owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_loads" ADD CONSTRAINT "academic_loads_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "academic_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_loads" ADD CONSTRAINT "academic_loads_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "academic_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_loads" ADD CONSTRAINT "academic_loads_import_operation_id_fkey" FOREIGN KEY ("import_operation_id") REFERENCES "import_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_load_classes" ADD CONSTRAINT "academic_load_classes_load_id_fkey" FOREIGN KEY ("load_id") REFERENCES "academic_loads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_confirmation_idempotency_keys" ADD CONSTRAINT "schedule_confirmation_idempotency_keys_import_operation_id_fkey" FOREIGN KEY ("import_operation_id") REFERENCES "import_operations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_confirmation_idempotency_keys" ADD CONSTRAINT "schedule_confirmation_idempotency_keys_load_id_fkey" FOREIGN KEY ("load_id") REFERENCES "academic_loads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

