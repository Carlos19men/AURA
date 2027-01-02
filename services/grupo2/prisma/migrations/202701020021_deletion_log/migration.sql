-- What was deleted, without content, owner or recipients. revoke_owner exists only while
-- the custodian has not confirmed that the document permissions of that student are gone.
CREATE TABLE grupo2.deletion_log (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('audit','all_data')),
  request_id text NOT NULL,
  deleted_audits integer NOT NULL CHECK (deleted_audits>=0),
  revoked_shares integer NOT NULL CHECK (revoked_shares>=0),
  external_revoked boolean NOT NULL,
  revoke_owner text,
  occurred timestamptz(3) NOT NULL,
  -- When the custodian was last asked. The next retry starts with the oldest.
  attempted timestamptz(3) NOT NULL,
  CHECK (revoke_owner IS NULL OR (kind='all_data' AND NOT external_revoked))
);
CREATE INDEX deletion_log_occurred_idx ON grupo2.deletion_log(occurred);
