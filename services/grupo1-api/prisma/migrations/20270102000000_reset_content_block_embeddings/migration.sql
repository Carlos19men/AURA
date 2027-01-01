-- The embedding model changed; old vectors are not comparable and are rebuilt on demand.
UPDATE "content_blocks" SET "embedding" = ARRAY[]::DOUBLE PRECISION[];
