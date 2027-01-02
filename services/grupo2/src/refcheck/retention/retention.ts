import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Sql, unavailable } from '../../operations/database.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import type { Call } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';
import { WriteExecutor } from '../../shared/write-executor.js';
import { lockOwnAudit } from '../shares/shares.js';


/** Deletes audits on request. Nothing deleted here can be recovered. */
@Injectable()
export class Retention {
  constructor(
    @Inject(WriteExecutor) private readonly writes: WriteExecutor,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  deleteAudit(call: Call) {
    return this.writes.execute(call, {
      apply: async ({ db }) => {
        if (!db) return unavailable();
        const now = this.clock();
        const audit = await lockOwnAudit(db, call, now);
        if (audit.version !== Number(call.input.query.expectedVersion)) throw new ProblemException('VERSION_OR_IDEMPOTENCY_CONFLICT');
        // Receipts of shares hold an address, and those of resolutions hold a reference.
        await db.$executeRaw`DELETE FROM grupo2.receipts WHERE subject=${call.actor.subject} AND split_part(kind,'_',1)='refcheck'
          AND (result->>'auditId'=${audit.id} OR result->>'referenceId' IN (SELECT id FROM grupo2.audit_references WHERE audit_id=${audit.id}))`;
        await db.$executeRaw`DELETE FROM grupo2.outbox WHERE topic='refcheck.auditoria.finalizada.v1' AND resource_id=${audit.job_id}`;
        const shares = await this.activeShares(db, [audit.id], now);
        await db.$executeRaw`DELETE FROM grupo2.audits WHERE id=${audit.id}`;
        await this.record(db, call, shares, now);
        return { auditId: audit.id, state: 'deleted' as const };
      },
      authorizeReplay: () => Promise.resolve(),
    });
  }

  private async activeShares(db: Sql, audits: string[], now: Date) {
    const [row] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM grupo2.audit_shares
      WHERE audit_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(audits)}::jsonb)) AND revoked IS NULL AND expires>${now}`;
    return row?.n ?? 0;
  }

  private record(db: Sql, call: Call, shares: number, now: Date) {
    return db.$executeRaw`INSERT INTO grupo2.deletion_log(id,kind,request_id,deleted_audits,revoked_shares,external_revoked,occurred)
      VALUES(${randomUUID()},'audit',${call.requestId},1,${shares}::int,false,${now})`;
  }
}
