-- CreateTable
CREATE TABLE "evaluation_plans" (
    "id" UUID NOT NULL,
    "owner_external_id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "course_name" TEXT NOT NULL,
    "confirmed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_plan_items" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "time" TEXT,
    "weight" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_plan_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "evaluation_plans_owner_external_id_idx" ON "evaluation_plans"("owner_external_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_plans_owner_external_id_document_id_key" ON "evaluation_plans"("owner_external_id", "document_id");

-- CreateIndex
CREATE INDEX "evaluation_plan_items_plan_id_idx" ON "evaluation_plan_items"("plan_id");

-- CreateIndex
CREATE INDEX "evaluation_plan_items_date_idx" ON "evaluation_plan_items"("date");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_plan_items_plan_id_ordinal_key" ON "evaluation_plan_items"("plan_id", "ordinal");

-- AddForeignKey
ALTER TABLE "evaluation_plan_items" ADD CONSTRAINT "evaluation_plan_items_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "evaluation_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
