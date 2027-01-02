-- Deleting a conversation keeps the references to the notes imported from it.
ALTER TABLE "import_references" DROP CONSTRAINT "import_references_conversation_id_fkey";
ALTER TABLE "import_references" ALTER COLUMN "conversation_id" DROP NOT NULL;
ALTER TABLE "import_references" ADD CONSTRAINT "import_references_conversation_id_fkey"
  FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Conversations created before automatic titles take theirs from the first question.
UPDATE "conversations" AS c
SET "title" = CASE
  WHEN char_length(q."question") > 60 THEN rtrim(left(q."question", 59)) || '…'
  ELSE q."question"
END
FROM (
  SELECT DISTINCT ON ("conversation_id")
    "conversation_id",
    btrim(regexp_replace("content", '\s+', ' ', 'g')) AS "question"
  FROM "messages"
  WHERE "role" = 'USER'
  ORDER BY "conversation_id", "sequence"
) AS q
WHERE q."conversation_id" = c."id" AND c."title" IS NULL AND q."question" <> '';
