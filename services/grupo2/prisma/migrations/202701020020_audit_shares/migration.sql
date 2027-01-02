-- One row per audit and recipient. Renewing keeps the row, its id and its link.
CREATE TABLE grupo2.audit_shares (
  id text PRIMARY KEY,
  audit_id text NOT NULL REFERENCES grupo2.audits(id) ON DELETE CASCADE,
  recipient text NOT NULL CHECK (recipient=lower(recipient) AND length(recipient)<=254 AND recipient ~ '@(est\.)?ucab\.edu\.ve$'),
  created timestamptz(3) NOT NULL,
  expires timestamptz(3) NOT NULL,
  revoked timestamptz(3),
  UNIQUE (audit_id,recipient)
);
CREATE INDEX audit_shares_recipient_idx ON grupo2.audit_shares(recipient);

-- The only rule that decides who reads an audit. Every read joins it, so a revocation applies to the next query.
CREATE FUNCTION grupo2.readable_audits(reader text, email text, moment timestamptz)
RETURNS TABLE (audit_id text, access text) LANGUAGE sql STABLE AS $$
  SELECT a.id, 'owner' FROM grupo2.audits a WHERE a.owner=reader AND a.expires>moment
  UNION ALL
  SELECT a.id, 'shared_read' FROM grupo2.audit_shares s JOIN grupo2.audits a ON a.id=s.audit_id
  WHERE s.recipient=email AND s.revoked IS NULL AND s.expires>moment AND a.expires>moment AND a.owner<>reader
$$;
