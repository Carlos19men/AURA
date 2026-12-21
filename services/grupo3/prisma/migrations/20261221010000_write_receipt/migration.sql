-- CreateTable
CREATE TABLE "Receipt" (
    "ownerId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "resourceId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("ownerId","operation","key")
);

-- CreateIndex
CREATE INDEX "Receipt_expiresAt_idx" ON "Receipt"("expiresAt");
