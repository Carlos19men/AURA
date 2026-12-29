-- A document input holds only a scoped selection. Never store a manuscript or token.
ALTER TABLE grupo2.audit_inputs
  ALTER COLUMN text DROP NOT NULL,
  ADD COLUMN selection jsonb,
  ADD CONSTRAINT input_one_source CHECK ((text IS NULL) <> (selection IS NULL));
ALTER TABLE grupo2.audits ADD COLUMN citations jsonb;
