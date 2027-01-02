-- CreateTable
CREATE TABLE "canvas_connections" (
    "id" UUID NOT NULL,
    "owner_external_id" TEXT NOT NULL,
    "encrypted_token" TEXT NOT NULL,
    "canvas_user_id" TEXT NOT NULL,
    "canvas_user_name" TEXT,
    "last_synced_at" TIMESTAMP(3),
    "last_sync_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "canvas_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "canvas_assignments" (
    "id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "owner_external_id" TEXT NOT NULL,
    "canvas_course_id" TEXT NOT NULL,
    "canvas_course_name" TEXT NOT NULL,
    "canvas_assignment_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "due_at" TIMESTAMP(3) NOT NULL,
    "points_possible" DOUBLE PRECISION,
    "html_url" TEXT,
    "submission_types" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "published" BOOLEAN NOT NULL DEFAULT true,
    "synced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "canvas_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "canvas_connections_owner_external_id_key" ON "canvas_connections"("owner_external_id");

-- CreateIndex
CREATE UNIQUE INDEX "canvas_assignments_owner_external_id_canvas_course_id_canvas_assignment_id_key" ON "canvas_assignments"("owner_external_id", "canvas_course_id", "canvas_assignment_id");

-- CreateIndex
CREATE INDEX "canvas_assignments_owner_external_id_due_at_idx" ON "canvas_assignments"("owner_external_id", "due_at");

-- CreateIndex
CREATE INDEX "canvas_assignments_connection_id_idx" ON "canvas_assignments"("connection_id");

-- AddForeignKey
ALTER TABLE "canvas_assignments" ADD CONSTRAINT "canvas_assignments_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "canvas_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
