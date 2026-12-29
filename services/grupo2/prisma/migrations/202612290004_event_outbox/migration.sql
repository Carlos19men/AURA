ALTER TABLE grupo2.jobs ADD COLUMN request_id text;

CREATE TABLE grupo2.outbox (
  event_id text PRIMARY KEY,
  topic text NOT NULL,
  resource_id text NOT NULL,
  resource_version integer NOT NULL CHECK (resource_version > 0),
  recipient text NOT NULL,
  occurred_at timestamptz(3) NOT NULL,
  payload jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_at timestamptz(3) NOT NULL,
  lease_token text,
  delivered_at timestamptz(3),
  UNIQUE (topic, resource_id, resource_version, recipient),
  CHECK (payload->>'eventId'=event_id AND payload->>'type'=topic
    AND payload->>'resourceId'=resource_id AND payload->'data'->>'ownerId'=recipient
    AND (payload->>'resourceVersion')::int=resource_version)
);
CREATE INDEX outbox_delivered_at_next_at_idx ON grupo2.outbox(delivered_at,next_at);
CREATE INDEX outbox_occurred_at_idx ON grupo2.outbox(occurred_at);

-- A terminal transition includes normal publication, explicit failure and bulk deadline expiry.
-- Rollback of the transaction also rolls back this insert. No network inside the transaction.
CREATE FUNCTION grupo2.audit_terminal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  event_key text := gen_random_uuid()::text;
  event_type text := 'refcheck.auditoria.finalizada.v1';
BEGIN
  INSERT INTO grupo2.outbox(event_id,topic,resource_id,resource_version,recipient,occurred_at,next_at,payload)
  VALUES(event_key,event_type,NEW.id,1,NEW.owner,NEW.updated,NEW.updated,
    jsonb_build_object('eventId',event_key,'type',event_type,'producer','g2.refcheck',
      'occurredAt',NEW.updated,'schemaVersion',1,'resourceId',NEW.id,'resourceVersion',1,
      'correlationId',NEW.request_id,'data',jsonb_build_object(
        'ownerId',NEW.owner,'outcome',NEW.status,'auditId',NEW.result->0->>'resourceId',
        'errorCode',NEW.error->>'code')));
  RETURN NEW;
END;
$$;
CREATE TRIGGER record_audit_terminal AFTER UPDATE OF status ON grupo2.jobs
  FOR EACH ROW WHEN (NEW.kind='refcheck_iniciar_auditoria'
    AND OLD.status IN ('queued','processing') AND NEW.status IN ('succeeded','failed'))
  EXECUTE FUNCTION grupo2.audit_terminal();
