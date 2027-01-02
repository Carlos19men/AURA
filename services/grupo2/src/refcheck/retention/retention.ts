import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { forget, type Sql, unavailable } from '../../operations/database.js';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import type { Call } from '../../shared/http.js';
import { within } from '../../shared/deadline.js';
import { failureType, ProblemException } from '../../shared/problem.js';
import { RECEIPT_TTL_MS, WriteExecutor } from '../../shared/write-executor.js';
import { lockIntake } from '../intake/intake.js';
import { lockOwnAudit } from '../shares/shares.js';
import { DOCUMENT_CUSTODIAN, type DocumentCustodian } from './custodian.js';

const HOUR = 60 * 60 * 1000;
const RECORD_LIFETIME = 30 * 24 * HOUR;
const MAX_DELETIONS_PER_HOUR = 5;
// The whole call has 3 seconds in the contract.
const CUSTODIAN_MS = 1500;
// A repeated call waits a little longer than the first one can take.
const REPLAY_MS = CUSTODIAN_MS + 500;
const POLL_MS = 100;
// Audits wait while the worker retries revocations.
const RETRY_MS = 10_000;
const BATCH = 200;

interface DataDeletion {
  deletedAudits: number;
  revokedShares: number;
  externalAuthorizationsRevoked: boolean;
}

/** Null in the receipt until the custodian answers or its time is over. Nobody receives it like that. */
type Receipt = Omit<DataDeletion, 'externalAuthorizationsRevoked'> & { externalAuthorizationsRevoked: boolean | null };

const isSettled = (receipt: Receipt): receipt is DataDeletion => receipt.externalAuthorizationsRevoked !== null;

interface Deletion {
  kind: 'audit' | 'all_data';
  audits: number;
  shares: number;
  /** Set while the custodian still has to confirm. */
  revokeOwner: string | null;
}

/** Deletes audits on request and when their time is over. Nothing deleted here can be recovered. */
@Injectable()
export class Retention {
  private readonly logger = new Logger(Retention.name);

  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(WriteExecutor) private readonly writes: WriteExecutor,
    @Inject(DOCUMENT_CUSTODIAN) private readonly custodian: DocumentCustodian | null,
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
        await this.record(db, call, { kind: 'audit', audits: 1, shares, revokeOwner: null }, now);
        return { auditId: audit.id, state: 'deleted' as const };
      },
      authorizeReplay: () => Promise.resolve(),
    });
  }

  async deleteAll(call: Call): Promise<DataDeletion> {
    const owner = call.actor.subject;
    let pending: { id: string; requested: Date } | null = null;
    const result = await this.writes.execute<Receipt>(call, {
      apply: async ({ db }) => {
        if (!db) return unavailable();
        const now = this.clock();
        // An audit that starts now waits, so it is either stopped here or belongs to the time after the deletion.
        await lockIntake(db, owner);
        await this.limit(db, owner, now);
        // The jobs go first: a worker that is publishing ends before its audit is looked for.
        await this.jobs.cancel(db, 'refcheck_iniciar_auditoria', owner);
        await db.$executeRaw`DELETE FROM grupo2.audit_inputs i USING grupo2.jobs j WHERE j.id=i.job_id AND j.owner=${owner}`;
        const audits = await db.$queryRaw<{ id: string; expires: Date }[]>`
          SELECT id, expires FROM grupo2.audits WHERE owner=${owner} ORDER BY id FOR UPDATE`;
        const visible = audits.filter(({ expires }) => expires > now).map(({ id }) => id);
        const shares = await this.activeShares(db, visible, now);
        await db.$executeRaw`DELETE FROM grupo2.audits WHERE owner=${owner}`;
        await db.$executeRaw`DELETE FROM grupo2.outbox WHERE topic='refcheck.auditoria.finalizada.v1' AND recipient=${owner}
          AND payload->'data'->>'auditId' IS NOT NULL`;
        // Last, to include the receipts of the writes that the locks above waited for.
        await forget(db, owner, 'refcheck');
        const id = await this.record(db, call, { kind: 'all_data', audits: visible.length, shares, revokeOwner: this.custodian ? owner : null }, now);
        if (this.custodian) pending = { id, requested: now };
        return { deletedAudits: visible.length, revokedShares: shares, externalAuthorizationsRevoked: this.custodian ? null : false };
      },
      authorizeReplay: () => Promise.resolve(),
    });
    // A Google failure must not bring the data back, so this runs after the commit. A replay never gets here.
    if (pending) return this.settle(call, await this.revokeExternal(pending, owner));
    return isSettled(result) ? result : this.awaitFirst(call);
  }

  /** Waits for the call that is asking the custodian. If that call is gone, the answer is that nothing was confirmed. */
  private async awaitFirst(call: Call): Promise<DataDeletion> {
    const started = performance.now();
    while (performance.now() - started < REPLAY_MS) {
      await sleep(POLL_MS);
      const receipt = await this.jobs.transaction((db) => this.receiptOf(db, call));
      if (isSettled(receipt)) return receipt;
    }
    return this.settle(call, false);
  }

  /** The first answer stays. Every call with the same key returns the stored one. */
  private settle(call: Call, revoked: boolean): Promise<DataDeletion> {
    return this.jobs.transaction(async (db) => {
      await db.$executeRaw`UPDATE grupo2.receipts SET result=jsonb_set(result,'{externalAuthorizationsRevoked}',to_jsonb(${revoked}::boolean))
        WHERE subject=${call.actor.subject} AND kind=${call.operationId} AND key=${call.idempotencyKey}
          AND result->'externalAuthorizationsRevoked'='null'::jsonb`;
      const receipt = await this.receiptOf(db, call);
      return isSettled(receipt) ? receipt : unavailable();
    });
  }

  private async receiptOf(db: Sql, call: Call) {
    const [row] = await db.$queryRaw<{ result: Receipt }[]>`SELECT result FROM grupo2.receipts
      WHERE subject=${call.actor.subject} AND kind=${call.operationId} AND key=${call.idempotencyKey}`;
    return row?.result ?? unavailable();
  }

  /** Runs every hour. Removes what reached its limit and retries the revocations that the custodian did not confirm. */
  async purge() {
    const now = this.clock();
    const ended = new Date(now.getTime() - RECORD_LIFETIME);
    const steps = {
      audits: () => this.purgeAudits(now),
      shares: () => this.jobs.transaction((db) => db.$executeRaw`DELETE FROM grupo2.audit_shares WHERE LEAST(expires,revoked)<=${ended}`),
      revocations: () => this.retryExternal(ended, now),
      log: () => this.purgeLog(ended),
    };
    for (const [name, step] of Object.entries(steps)) {
      try {
        await step();
      } catch (error) {
        this.logger.error(`purge=${name} type=${failureType(error)}`);
      }
    }
  }

  private async purgeAudits(now: Date) {
    for (let deleted = BATCH; deleted === BATCH;) {
      deleted = await this.jobs.transaction((db) => db.$executeRaw`DELETE FROM grupo2.audits
        WHERE id IN (SELECT id FROM grupo2.audits WHERE expires<=${now} ORDER BY expires LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)`);
    }
  }

  private async purgeLog(ended: Date) {
    const abandoned = await this.jobs.transaction((db) => db.$queryRaw<{ pending: boolean }[]>`
      DELETE FROM grupo2.deletion_log WHERE occurred<=${ended} RETURNING revoke_owner IS NOT NULL AS pending`);
    const lost = abandoned.filter(({ pending }) => pending).length;
    if (lost) this.logger.error(`${lost} document revocations were not confirmed in 30 days`);
  }

  /** Starts with the ones that have waited longest, so a revocation that always fails cannot hold back the others. */
  private async retryExternal(since: Date, now: Date) {
    if (!this.custodian) return;
    const rows = await this.jobs.transaction((db) => db.$queryRaw<{ id: string; owner: string; requested: Date }[]>`
      SELECT id, revoke_owner AS owner, occurred AS requested FROM grupo2.deletion_log
      WHERE revoke_owner IS NOT NULL AND occurred>${since} ORDER BY attempted, occurred`);
    const started = performance.now();
    for (const row of rows) {
      if (performance.now() - started >= RETRY_MS) return;
      await this.jobs.transaction((db) => db.$executeRaw`UPDATE grupo2.deletion_log SET attempted=${now} WHERE id=${row.id}`);
      await this.revokeExternal(row, row.owner);
    }
  }

  private async revokeExternal({ id, requested }: { id: string; requested: Date }, owner: string) {
    try {
      await within(CUSTODIAN_MS, async (signal) => this.custodian?.revokeAll(owner, requested, signal));
      await this.jobs.transaction((db) => db.$executeRaw`UPDATE grupo2.deletion_log SET external_revoked=true, revoke_owner=NULL WHERE id=${id}`);
      return true;
    } catch {
      // The message can carry user data.
      this.logger.warn(`deletion=${id} document revocation not confirmed`);
      return false;
    }
  }

  /** The receipts live for a day, so they also tell how many deletions the last hour had. */
  private async limit(db: Sql, owner: string, now: Date) {
    const since = new Date(now.getTime() - HOUR + RECEIPT_TTL_MS);
    const [recent] = await db.$queryRaw<{ n: number; oldest: Date | null }[]>`SELECT count(*)::int AS n, min(expires) AS oldest
      FROM grupo2.receipts WHERE subject=${owner} AND kind='refcheck_eliminar_datos' AND expires>${since}`;
    if (recent?.oldest && recent.n >= MAX_DELETIONS_PER_HOUR) {
      throw new ProblemException('RATE_LIMITED', { retryAfterSeconds: Math.ceil((recent.oldest.getTime() - since.getTime()) / 1000) });
    }
  }

  private async activeShares(db: Sql, audits: string[], now: Date) {
    const [row] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM grupo2.audit_shares
      WHERE audit_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(audits)}::jsonb)) AND revoked IS NULL AND expires>${now}`;
    return row?.n ?? 0;
  }

  private async record(db: Sql, call: Call, { kind, audits, shares, revokeOwner }: Deletion, now: Date) {
    const id = randomUUID();
    await db.$executeRaw`INSERT INTO grupo2.deletion_log(id,kind,request_id,deleted_audits,revoked_shares,external_revoked,revoke_owner,occurred,attempted)
      VALUES(${id},${kind},${call.requestId},${audits}::int,${shares}::int,false,${revokeOwner},${now},${now})`;
    return id;
  }
}
