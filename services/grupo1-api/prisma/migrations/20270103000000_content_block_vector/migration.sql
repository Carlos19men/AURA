-- Store embeddings as pgvector values; existing 768-dimension vectors are kept.
CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE "content_blocks" ALTER COLUMN "embedding" DROP DEFAULT;

ALTER TABLE "content_blocks" ALTER COLUMN "embedding" TYPE vector(768)
  USING CASE WHEN cardinality("embedding") = 768 THEN "embedding"::vector(768) END;
