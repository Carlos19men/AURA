export interface ShareRow {
  id: string;
  audit_id: string;
  recipient: string;
  // Inside an aggregated JSON column the instants arrive as text.
  created: Date | string;
  expires: Date | string;
  revoked: Date | string | null;
}

export interface Share {
  shareId: string;
  auditId: string;
  recipientEmail: string;
  access: 'read_only';
  state: 'active' | 'revoked' | 'expired';
  createdAt: string;
  expiresAt: string;
  url: string;
}

export function presentShare(row: ShareRow, now: Date): Share {
  const expires = new Date(row.expires);
  return {
    shareId: row.id,
    auditId: row.audit_id,
    recipientEmail: row.recipient,
    access: 'read_only',
    state: row.revoked ? 'revoked' : expires <= now ? 'expired' : 'active',
    createdAt: new Date(row.created).toISOString(),
    expiresAt: expires.toISOString(),
    // The address of the report, not a credential: the recipient must sign in.
    url: `/api/v1/refcheck/auditorias/${row.audit_id}`,
  };
}
