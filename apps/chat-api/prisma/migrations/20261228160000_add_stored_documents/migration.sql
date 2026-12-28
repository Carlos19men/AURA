-- CreateTable
CREATE TABLE "stored_documents" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "original_name" TEXT NOT NULL,
    "media_type" TEXT NOT NULL,
    "extension" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "checksum_sha256" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stored_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stored_documents_storage_key_key" ON "stored_documents"("storage_key");

-- CreateIndex
CREATE INDEX "stored_documents_owner_id_created_at_idx" ON "stored_documents"("owner_id", "created_at");

-- CreateIndex
CREATE INDEX "stored_documents_expires_at_idx" ON "stored_documents"("expires_at");

-- AddForeignKey
ALTER TABLE "stored_documents" ADD CONSTRAINT "stored_documents_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
