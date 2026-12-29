CREATE SCHEMA IF NOT EXISTS grupo2;
CREATE TABLE grupo2.jobs (
  id text PRIMARY KEY, service text NOT NULL, owner text NOT NULL, kind text NOT NULL,
  status text NOT NULL CHECK (status IN ('queued','processing','succeeded','failed')),
  completed integer NOT NULL CHECK (completed >= 0),
  total integer CHECK (total >= completed),
  created timestamptz(3) NOT NULL, updated timestamptz(3) NOT NULL,
  expires timestamptz(3) NOT NULL, deadline timestamptz(3) NOT NULL,
  token text, lease timestamptz(3), result jsonb, error jsonb,
  CHECK ((service='g2.refcheck' AND kind='refcheck_iniciar_auditoria')
      OR (service='g2.boomerang' AND kind IN ('boomerang_iniciar_ronda','boomerang_eliminar_datos'))),
  CHECK ((status='processing') = (token IS NOT NULL) AND (token IS NULL) = (lease IS NULL)),
  CHECK ((status='failed') = (error IS NOT NULL)),
  CHECK ((status='succeeded') = (result IS NOT NULL)),
  CHECK (status <> 'succeeded' OR (total IS NOT NULL AND completed=total))
);
CREATE INDEX jobs_service_owner_status_idx ON grupo2.jobs(service,owner,status);
CREATE INDEX jobs_expires_idx ON grupo2.jobs(expires);
CREATE INDEX jobs_ready ON grupo2.jobs(kind,created,id) WHERE status IN ('queued','processing');
CREATE TABLE grupo2.receipts (
  subject text NOT NULL, kind text NOT NULL, key text NOT NULL, digest text NOT NULL,
  result jsonb NOT NULL, expires timestamptz(3) NOT NULL,
  PRIMARY KEY (subject,kind,key)
);
CREATE INDEX receipts_expires_idx ON grupo2.receipts(expires);
CREATE TABLE grupo2.confirmations (digest text PRIMARY KEY, expires timestamptz(3) NOT NULL);
CREATE INDEX confirmations_expires_idx ON grupo2.confirmations(expires);
