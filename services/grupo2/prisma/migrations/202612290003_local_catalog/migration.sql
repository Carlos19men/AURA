-- Reviewed local metadata only. Retirement keeps the source identity and increases version.
CREATE TABLE grupo2.local_records (
  id                 text PRIMARY KEY,
  version            integer NOT NULL CHECK (version > 0),
  kind               text NOT NULL CHECK (kind IN ('thesis','book','other')),
  state              text NOT NULL CHECK (state IN ('active','retired')),
  record             jsonb NOT NULL,
  call_number        text,
  provenance         jsonb NOT NULL,
  reviewer           text NOT NULL,
  reviewed_at        timestamptz(3) NOT NULL,
  source_origin      text NOT NULL,
  remote_id          text,
  source_url         text,
  record_fingerprint text NOT NULL,
  title_search       text NOT NULL,
  authors_search     text NOT NULL,
  match_keys         text[] NOT NULL,
  UNIQUE (source_origin,remote_id),
  CHECK ((remote_id IS NULL) = (source_url IS NULL))
);
CREATE INDEX local_records_state_kind_idx ON grupo2.local_records (state,kind);
CREATE INDEX local_records_match_keys_idx ON grupo2.local_records USING gin(match_keys);
