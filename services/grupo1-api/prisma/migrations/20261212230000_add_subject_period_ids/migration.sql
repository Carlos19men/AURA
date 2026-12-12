-- Add required SyncNotes context without creating academic foreign keys.
ALTER TABLE "study_materials"
ADD COLUMN "subject_id" TEXT,
ADD COLUMN "period_id" TEXT;

-- Preserve existing local fixtures/materials while making the new context required.
UPDATE "study_materials"
SET
  "subject_id" = 'subject-legacy-unassigned',
  "period_id" = 'period-legacy-unassigned'
WHERE "subject_id" IS NULL OR "period_id" IS NULL;

ALTER TABLE "study_materials"
ALTER COLUMN "subject_id" SET NOT NULL,
ALTER COLUMN "period_id" SET NOT NULL;

CREATE INDEX "study_materials_subject_id_idx" ON "study_materials"("subject_id");
CREATE INDEX "study_materials_period_id_idx" ON "study_materials"("period_id");
