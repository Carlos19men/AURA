-- RC-01 audits have no diagnostics. NULL distinguishes them from an analyzed audit.
ALTER TABLE grupo2.audits ADD COLUMN analysis jsonb;
ALTER TABLE grupo2.audit_references ADD COLUMN diagnosis jsonb;
