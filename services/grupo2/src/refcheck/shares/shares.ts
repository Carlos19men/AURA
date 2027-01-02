import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Sql, unavailable } from '../../operations/database.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import type { Call } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';
import { WriteExecutor } from '../../shared/write-executor.js';
import { VERIFIED_EMAILS, type VerifiedEmails } from './access.js';
import { presentShare, type Share, type ShareRow } from './share.js';

const DAY = 24 * 60 * 60 * 1000;
const MAX_ACTIVE = 5;

interface ShareInput {
  expectedVersion: number;
  recipientEmail: string;
  expiresInDays: number;
}

const missing = () => new ProblemException('RESOURCE_NOT_FOUND');

/** Locks the audit first, like a resolution and a deletion, so these changes wait for each other. */
export async function lockOwnAudit(db: Sql, call: Call, now: Date) {
  const [audit] = await db.$queryRaw<{ id: string; job_id: string; version: number; expires: Date }[]>`
    SELECT id, job_id, version, expires FROM grupo2.audits
    WHERE id=${call.input.path.auditId} AND owner=${call.actor.subject} AND expires>${now} FOR UPDATE`;
  if (!audit) throw missing();
  return audit;
}

/** Grants and revokes read access to one audit. Only its owner can do either. */
@Injectable()
export class Shares {
  constructor(
    @Inject(WriteExecutor) private readonly writes: WriteExecutor,
    @Inject(VERIFIED_EMAILS) private readonly emails: VerifiedEmails | null,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  grant(call: Call) {
    // Without verified addresses the recipient could never open the report.
    if (!this.emails) return unavailable();
    const { expectedVersion, recipientEmail, expiresInDays } = call.input.body as ShareInput;
    const recipient = recipientEmail.toLowerCase();
    return this.write(call, async (db, now) => {
      const audit = await lockOwnAudit(db, call, now);
      if (audit.version !== expectedVersion) throw new ProblemException('VERSION_OR_IDEMPOTENCY_CONFLICT');
      // Only the other recipients count, so a student with five can still renew any of them.
      const [others] = await db.$queryRaw<{ active: number }[]>`SELECT count(*)::int AS active FROM grupo2.audit_shares
        WHERE audit_id=${audit.id} AND recipient<>${recipient} AND revoked IS NULL AND expires>${now}`;
      if (!others || others.active >= MAX_ACTIVE) throw new ProblemException('STATE_CONFLICT');
      const expires = new Date(Math.min(now.getTime() + expiresInDays * DAY, audit.expires.getTime()));
      const [share] = await db.$queryRaw<ShareRow[]>`
        INSERT INTO grupo2.audit_shares(id,audit_id,recipient,created,expires)
        VALUES(${randomUUID()},${audit.id},${recipient},${now},${expires})
        ON CONFLICT(audit_id,recipient) DO UPDATE SET expires=excluded.expires, revoked=NULL
        RETURNING *`;
      return share;
    });
  }

  revoke(call: Call) {
    return this.write(call, async (db, now) => {
      const audit = await lockOwnAudit(db, call, now);
      const { shareId } = call.input.path;
      await db.$executeRaw`UPDATE grupo2.audit_shares SET revoked=${now}
        WHERE id=${shareId} AND audit_id=${audit.id} AND revoked IS NULL AND expires>${now}`;
      const [share] = await db.$queryRaw<ShareRow[]>`
        SELECT * FROM grupo2.audit_shares WHERE id=${shareId} AND audit_id=${audit.id}`;
      return share;
    });
  }

  private write(call: Call, change: (db: Sql, now: Date) => Promise<ShareRow | undefined>) {
    return this.writes.execute<Share>(call, {
      apply: async ({ db }) => {
        if (!db) return unavailable();
        const now = this.clock();
        const share = await change(db, now);
        if (!share) throw missing();
        return presentShare(share, now);
      },
      authorizeReplay: async ({ db }) => {
        if (!db) return unavailable();
        await lockOwnAudit(db, call, this.clock());
      },
    });
  }
}
