-- CreateTable
CREATE TABLE "import_references" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "document_name" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "operation_id" TEXT NOT NULL,
    "status_url" TEXT NOT NULL,
    "material_id" TEXT,
    "status" TEXT NOT NULL,
    "error_code" TEXT,
    "error_message" TEXT,
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "import_references_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "import_references_operation_id_key" ON "import_references"("operation_id");

-- CreateIndex
CREATE INDEX "import_references_owner_id_conversation_id_created_at_idx" ON "import_references"("owner_id", "conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "import_references_conversation_id_idx" ON "import_references"("conversation_id");

-- AddForeignKey
ALTER TABLE "import_references" ADD CONSTRAINT "import_references_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_references" ADD CONSTRAINT "import_references_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
