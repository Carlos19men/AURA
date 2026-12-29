-- Existing jobs remain independent. Clear the selection at every terminal transition.
ALTER TABLE "Review" ADD COLUMN "refCheckStamp" TEXT;
