-- The pasted list lives here only until its job ends.
CREATE TABLE grupo2.audit_inputs (
  job_id text PRIMARY KEY REFERENCES grupo2.jobs(id) ON DELETE CASCADE,
  label text, style_hint text NOT NULL CHECK (style_hint IN ('apa','ieee','auto')),
  text text NOT NULL
);
-- job_id has no foreign key: a job is purged after 7 days and its audit lives for 90.
CREATE TABLE grupo2.audits (
  id text PRIMARY KEY, owner text NOT NULL, job_id text NOT NULL UNIQUE,
  label text, style_hint text NOT NULL CHECK (style_hint IN ('apa','ieee','auto')),
  source_kind text NOT NULL CHECK (source_kind IN ('pasted_references','google_docs')),
  version integer NOT NULL CHECK (version >= 1),
  citation_applicable boolean NOT NULL,
  citations_without_reference integer CHECK (citations_without_reference >= 0),
  uncited_references integer CHECK (uncited_references >= 0),
  created timestamptz(3) NOT NULL, updated timestamptz(3) NOT NULL, expires timestamptz(3) NOT NULL,
  CHECK (citation_applicable OR (citations_without_reference IS NULL AND uncited_references IS NULL))
);
CREATE INDEX audits_owner_updated_id_idx ON grupo2.audits(owner,updated,id);
CREATE INDEX audits_expires_idx ON grupo2.audits(expires);
CREATE TABLE grupo2.audit_references (
  audit_id text NOT NULL REFERENCES grupo2.audits(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 300),
  id text NOT NULL UNIQUE, raw_text text NOT NULL,
  PRIMARY KEY (audit_id,position)
);
