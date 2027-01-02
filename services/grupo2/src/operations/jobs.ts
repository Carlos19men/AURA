import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { Clock } from '../shared/clock.js';
import type { Call } from '../shared/http.js';
import { policyOf, type ServiceId } from '../shared/operations.js';
import { ProblemException } from '../shared/problem.js';
import type { WriteExecutor } from '../shared/write-executor.js';
import { PostgresStore, type Sql, unavailable } from './database.js';
import { accepted, type Failure, JobFailure, type Kind, outcome, policies, prefix, week } from './model.js';

type Row = {
  id: string; kind: Kind; owner: string; status: string; completed: number; total: number | null;
  created: Date; updated: Date; expires: Date; deadline: Date; result: unknown; error: unknown;
};
export type Lease = Pick<Row, 'id'|'kind'|'owner'|'completed'|'total'|'deadline'> & { token: string };
type Publish = (db: Sql, job: Lease) => Promise<string | null>;
const missing = () => new ProblemException('RESOURCE_NOT_FOUND');
const leaseMs = 30_000;
const valid = (n: number) => Number.isInteger(n) && n >= 0 && n <= 2147483647;

export class Jobs {
  private readonly logger = new Logger(Jobs.name);

  constructor(private readonly store: PostgresStore | null, private readonly writes: WriteExecutor, private readonly clock: Clock) {}

  // Called by the three domain POST/DELETE handlers. Neither input text nor a provider token enters jobs.
  enqueue(call: Call, total: number | null, prepare?: (db: Sql, id: string) => Promise<void>) {
    const kind = call.operationId;
    if (!(kind === 'refcheck_iniciar_auditoria' || kind === 'boomerang_iniciar_ronda' || kind === 'boomerang_eliminar_datos') ||
        (total !== null && !valid(total))) throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');
    const {service, seconds} = policies[kind];
    const owner = call.actor.subject;
    return this.writes.execute<ReturnType<typeof accepted>>(call, {
      apply: async ({db}) => {
        if (!db) return unavailable();
        const id = randomUUID();
        const now = this.clock();
        const deadline = new Date(now.getTime() + seconds * 1000);
        await db.$executeRaw`INSERT INTO grupo2.jobs(id,service,owner,kind,status,completed,total,created,updated,expires,deadline,request_id)
          VALUES(${id},${service},${owner},${kind},'queued',0,${total}::int,${now},${now},${new Date(now.getTime()+week)},${deadline},${call.requestId ?? null})`;
        await prepare?.(db, id);
        return accepted(kind,id);
      },
      authorizeReplay: async ({db}, result) => {
        if (!db) return unavailable();
        await this.visible(db, service, owner, result.operationId);
      },
    });
  }

  private get database() { return this.store ?? unavailable(); }

  /** Lets a domain read and clean its own tables outside enqueue and publish. */
  transaction<T>(work: (db: Sql) => Promise<T>) { return this.database.run(work); }

  private async visible(db: Sql, service: ServiceId, owner: string, id: string) {
    const rows = await db.$queryRaw<Row[]>`SELECT * FROM grupo2.jobs
      WHERE id=${id} AND service=${service} AND owner=${owner} AND expires>${this.clock()}`;
    if (!rows[0]) throw missing();
    return rows[0];
  }

  async read(call: Call) {
    const id = call.input.path.operationId;
    if (!id || !this.store) throw missing();
    const row = await this.store.run(db => this.visible(db, policyOf(call.operationId).service, call.actor.subject, id));
    return { operationId: row.id, kind: row.kind, status: row.status, createdAt: row.created.toISOString(),
      updatedAt: row.updated.toISOString(), expiresAt: row.expires.toISOString(),
      progress: { completed: row.completed, total: row.total, unit: policies[row.kind].unit },
      resultRefs: row.result ?? [], error: row.error };
  }

  async claim(kind: Kind): Promise<Lease | null> {
    const now = this.clock();
    const rows = await this.database.run(db => db.$queryRaw<Lease[]>`
      UPDATE grupo2.jobs SET status='processing', updated=${now}, token=${randomUUID()},
        lease=LEAST(deadline,${new Date(now.getTime()+leaseMs)})
      WHERE id=(SELECT id FROM grupo2.jobs WHERE kind=${kind} AND deadline>${now}
        AND (status='queued' OR (status='processing' AND lease<=${now}))
        ORDER BY created,id LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id,kind,owner,completed,total,deadline,token`);
    return rows[0] ?? null;
  }

  renew(job: Lease, completed: number, total: number | null) {
    if (!valid(completed) || (total !== null && (!valid(total) || total < completed))) throw new RangeError('progress');
    const now = this.clock();
    return this.database.run(async db => (await db.$executeRaw`UPDATE grupo2.jobs SET
      completed=${completed}::int,total=${total}::int,updated=${now},lease=LEAST(deadline,${new Date(now.getTime()+leaseMs)})
      WHERE id=${job.id} AND token=${job.token} AND status='processing' AND lease>${now}
        AND completed<=${completed} AND (total IS NULL OR total=${total}::int)`) === 1);
  }

  private finish(job: Lease, publish: Publish | null, failure?: Failure) {
    return this.database.run(async db => {
      const rows = await db.$queryRaw<Row[]>`SELECT * FROM grupo2.jobs WHERE id=${job.id}
        AND token=${job.token} AND status='processing' AND lease>${this.clock()} FOR UPDATE`;
      const row = rows[0];
      if (!row) return false;
      const ref = publish ? await publish(db,job) : null;
      const final = outcome(row.kind,row.id,ref,failure);
      const now = this.clock();
      const changed = await db.$executeRaw`UPDATE grupo2.jobs SET status=${final.status}, token=NULL, lease=NULL,
        updated=${now},expires=${new Date(now.getTime()+week)},
        completed=CASE WHEN ${!failure} THEN COALESCE(total,completed) ELSE completed END,
        total=CASE WHEN ${!failure} THEN COALESCE(total,completed) ELSE total END,
        result=${failure ? null : JSON.stringify(final.resultRefs)}::jsonb,
        error=${failure ? JSON.stringify(final.error) : null}::jsonb
        WHERE id=${row.id} AND lease>${now}`;
      if (changed !== 1) throw new Error('Lease expired during publication');
      return true;
    });
  }

  // Each domain calls this from a worker, outside the HTTP request. Only the final write runs under lock.
  async runOne(kind: Kind, processJob: (job: Lease) => Promise<Publish>) {
    await this.expire();
    const job = await this.claim(kind);
    if (!job) return false;
    try {
      const publish = await processJob(job);
      return await this.finish(job,publish);
    } catch (error) {
      if (error instanceof ProblemException && error.code === 'EXTERNAL_AUTHORIZATION_REQUIRED') {
        return this.finish(job, null, error.code);
      }
      if (error instanceof JobFailure) return this.finish(job,null,error.code);
      const code = error instanceof ProblemException ? error.code : 'INTERNAL_ERROR';
      if (kind === 'boomerang_iniciar_ronda' && (code === 'STATE_CONFLICT' || code === 'PROCESSING_DEADLINE_EXCEEDED')) {
        return this.finish(job, null, code);
      }
      // The message can carry user data.
      if (code === 'INTERNAL_ERROR') this.logger.error(`job=${job.id} type=${error instanceof Error ? error.name : typeof error}`);
      return this.finish(job,null,code === 'DEPENDENCY_UNAVAILABLE' || code === 'INVALID_OR_INSUFFICIENT_INPUT' ? code : 'INTERNAL_ERROR');
    }
  }

  async expire() {
    const now = this.clock();
    const error = outcome('refcheck_iniciar_auditoria','deadline',null,'PROCESSING_DEADLINE_EXCEEDED').error;
    return this.database.run(db => db.$executeRaw`UPDATE grupo2.jobs SET status='failed',token=NULL,lease=NULL,
      error=${JSON.stringify(error)}::jsonb || jsonb_build_object('requestId',id,'instance','/api/v1/' || split_part(service,'.',2) || '/operaciones/' || id),
      updated=${now},expires=${new Date(now.getTime()+week)}
      WHERE status IN ('queued','processing') AND deadline<=${now}`);
  }

  /** Ends the unfinished jobs of one owner in the caller's transaction. Their workers can no longer publish. */
  async cancel(db: Sql, kind: Kind, owner: string) {
    const now = this.clock();
    const { error } = outcome(kind, 'cancelled', null, 'STATE_CONFLICT');
    return db.$executeRaw`UPDATE grupo2.jobs SET status='failed',token=NULL,lease=NULL,
      error=${JSON.stringify(error)}::jsonb || jsonb_build_object('requestId',id,'instance',${prefix(kind) + '/operaciones/'} || id),
      updated=${now},expires=${new Date(now.getTime()+week)}
      WHERE kind=${kind} AND owner=${owner} AND status IN ('queued','processing')`;
  }

  async purge() {
    const now=this.clock();
    // One transaction per table: holding two at once can deadlock with a deletion that takes them in another order.
    await this.database.run(db => db.$executeRaw`DELETE FROM grupo2.receipts WHERE expires<=${now}`);
    await this.database.run(db => db.$executeRaw`DELETE FROM grupo2.confirmations WHERE expires<=${now}`);
    await this.database.run(db => db.$executeRaw`DELETE FROM grupo2.outbox WHERE occurred_at<=${new Date(now.getTime()-week)}`);
    return this.database.run(db => db.$executeRaw`DELETE FROM grupo2.jobs WHERE expires<=${now}`);
  }
}
