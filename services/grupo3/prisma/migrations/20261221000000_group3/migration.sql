-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "grupo3";

-- CreateEnum
CREATE TYPE "ReviewState" AS ENUM ('queued', 'processing', 'succeeded', 'failed');

-- CreateTable
CREATE TABLE "StudyPlan" (
    "id" UUID NOT NULL,
    "ownerId" TEXT NOT NULL,
    "parentId" UUID,
    "schedule" JSONB NOT NULL,
    "plan" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StudyPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Review" (
    "id" UUID NOT NULL,
    "ownerId" TEXT NOT NULL,
    "documentId" TEXT,
    "format" TEXT NOT NULL,
    "state" "ReviewState" NOT NULL DEFAULT 'queued',
    "result" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudyPlan_ownerId_id_idx" ON "StudyPlan"("ownerId", "id");

-- CreateIndex
CREATE INDEX "StudyPlan_expiresAt_idx" ON "StudyPlan"("expiresAt");

-- CreateIndex
CREATE INDEX "Review_state_createdAt_idx" ON "Review"("state", "createdAt");

-- CreateIndex
CREATE INDEX "Review_ownerId_id_idx" ON "Review"("ownerId", "id");

-- CreateIndex
CREATE INDEX "Review_expiresAt_idx" ON "Review"("expiresAt");
