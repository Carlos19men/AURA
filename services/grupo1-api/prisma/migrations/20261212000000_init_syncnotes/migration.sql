-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "MaterialVisibility" AS ENUM ('PRIVATE', 'SHARED');

-- CreateEnum
CREATE TYPE "MaterialStatus" AS ENUM ('ACTIVE', 'ARCHIVED', 'REVOKED');

-- CreateEnum
CREATE TYPE "MaterialVersionStatus" AS ENUM ('PROCESSING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "ContentBlockType" AS ENUM ('TEXT', 'CODE', 'FORMULA', 'TABLE');

-- CreateEnum
CREATE TYPE "OperationType" AS ENUM ('INGEST', 'EXTRACT', 'NORMALIZE');

-- CreateEnum
CREATE TYPE "OperationStatus" AS ENUM ('QUEUED', 'PROCESSING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "SourceType" AS ENUM ('UPLOAD', 'EXTERNAL_REFERENCE');

-- CreateEnum
CREATE TYPE "PermissionRole" AS ENUM ('VIEWER');

-- CreateEnum
CREATE TYPE "AudienceType" AS ENUM ('USER');

-- CreateTable
CREATE TABLE "owners" (
    "id" UUID NOT NULL,
    "external_id" TEXT NOT NULL,
    "display_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "owners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "study_materials" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "visibility" "MaterialVisibility" NOT NULL DEFAULT 'PRIVATE',
    "status" "MaterialStatus" NOT NULL DEFAULT 'ACTIVE',
    "retention_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "study_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_versions" (
    "id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "status" "MaterialVersionStatus" NOT NULL DEFAULT 'PROCESSING',
    "checksum" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "material_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_blocks" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "block_type" "ContentBlockType" NOT NULL,
    "text" TEXT NOT NULL,
    "source_locator" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processing_operations" (
    "id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "version_id" UUID,
    "operation_type" "OperationType" NOT NULL,
    "status" "OperationStatus" NOT NULL DEFAULT 'QUEUED',
    "idempotency_key" TEXT,
    "error_code" TEXT,
    "error_message" TEXT,
    "retention_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "processing_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_permissions" (
    "id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "grantee_id" UUID NOT NULL,
    "audience" "AudienceType" NOT NULL DEFAULT 'USER',
    "role" "PermissionRole" NOT NULL DEFAULT 'VIEWER',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "material_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sources" (
    "id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "source_type" "SourceType" NOT NULL,
    "reference" TEXT,
    "label" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sources_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "owners_external_id_key" ON "owners"("external_id");

-- CreateIndex
CREATE INDEX "study_materials_owner_id_status_idx" ON "study_materials"("owner_id", "status");

-- CreateIndex
CREATE INDEX "study_materials_owner_id_visibility_idx" ON "study_materials"("owner_id", "visibility");

-- CreateIndex
CREATE INDEX "material_versions_material_id_status_idx" ON "material_versions"("material_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "material_versions_material_id_version_number_key" ON "material_versions"("material_id", "version_number");

-- CreateIndex
CREATE INDEX "content_blocks_version_id_ordinal_idx" ON "content_blocks"("version_id", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "content_blocks_version_id_ordinal_key" ON "content_blocks"("version_id", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "processing_operations_idempotency_key_key" ON "processing_operations"("idempotency_key");

-- CreateIndex
CREATE INDEX "processing_operations_material_id_status_idx" ON "processing_operations"("material_id", "status");

-- CreateIndex
CREATE INDEX "processing_operations_version_id_idx" ON "processing_operations"("version_id");

-- CreateIndex
CREATE INDEX "material_permissions_grantee_id_material_id_idx" ON "material_permissions"("grantee_id", "material_id");

-- CreateIndex
CREATE UNIQUE INDEX "material_permissions_material_id_grantee_id_key" ON "material_permissions"("material_id", "grantee_id");

-- CreateIndex
CREATE INDEX "sources_material_id_source_type_idx" ON "sources"("material_id", "source_type");

-- AddForeignKey
ALTER TABLE "study_materials" ADD CONSTRAINT "study_materials_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_versions" ADD CONSTRAINT "material_versions_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "study_materials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_blocks" ADD CONSTRAINT "content_blocks_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "material_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_operations" ADD CONSTRAINT "processing_operations_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "study_materials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_operations" ADD CONSTRAINT "processing_operations_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "material_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_permissions" ADD CONSTRAINT "material_permissions_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "study_materials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_permissions" ADD CONSTRAINT "material_permissions_grantee_id_fkey" FOREIGN KEY ("grantee_id") REFERENCES "owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sources" ADD CONSTRAINT "sources_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "study_materials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

