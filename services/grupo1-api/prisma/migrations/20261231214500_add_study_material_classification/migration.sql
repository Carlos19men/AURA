-- AlterTable
ALTER TABLE "study_materials"
ADD COLUMN "nrc" TEXT,
ADD COLUMN "teacher_name" TEXT,
ADD COLUMN "term_cut" SMALLINT,
ADD COLUMN "topic" TEXT;

-- CreateIndex
CREATE INDEX "study_materials_nrc_idx" ON "study_materials"("nrc");

-- CreateIndex
CREATE INDEX "study_materials_term_cut_idx" ON "study_materials"("term_cut");
