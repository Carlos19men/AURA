import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Sql } from '../../operations/database.js';
import { Jobs, type Lease } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import type { Call } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';
import { REFERENCE_ANALYZER, type ReferenceAnalyzer, type StyleHint } from './analyzer.js';
import { segment } from './segment.js';

const HOUR = 60 * 60 * 1000;
const MAX_STARTS_PER_HOUR = 5;
const AUDIT_LIFETIME = 90 * 24 * HOUR;

interface AuditInput {
  label: string | null;
  styleHint: StyleHint;
  source: { kind: 'pasted_references'; text: string } | { kind: 'google_docs' };
}

@Injectable()
export class AuditIntake {
  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(REFERENCE_ANALYZER) private readonly analyzer: ReferenceAnalyzer | null,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  start(call: Call) {
    const { label, styleHint, source } = call.input.body as AuditInput;
    // Google Docs arrives with RC-05.
    if (source.kind !== 'pasted_references' || !this.analyzer) throw new ProblemException('DEPENDENCY_UNAVAILABLE');
    const { text } = source;
    if (!text.trim()) throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', { errors: [{ path: '/source/text', message: 'must not be blank' }] });
    return this.jobs.enqueue(call, null, async (db, id) => {
      await this.admit(db, call.actor.subject, id);
      await db.$executeRaw`INSERT INTO grupo2.audit_inputs(job_id,label,style_hint,text) VALUES(${id},${label},${styleHint},${text})`;
    });
  }

  /** Applies the limits of a student to a new job. The lock makes simultaneous starts count each other. */
  private async admit(db: Sql, owner: string, id: string) {
    const now = this.clock();
    await db.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${`refcheck-intake:${owner}`}, 0))`;
    const rows = await db.$queryRaw<{ active: number; recent: number; oldest: Date | null }[]>`
      SELECT count(*) FILTER (WHERE status IN ('queued','processing') AND deadline>${now})::int AS active,
        count(*) FILTER (WHERE created>${new Date(now.getTime() - HOUR)})::int AS recent,
        min(created) FILTER (WHERE created>${new Date(now.getTime() - HOUR)}) AS oldest
      FROM grupo2.jobs WHERE service='g2.refcheck' AND owner=${owner} AND kind='refcheck_iniciar_auditoria' AND id<>${id}`;
    const { active = 0, recent = 0, oldest = null } = rows[0] ?? {};
    if (active > 0) throw new ProblemException('STATE_CONFLICT');
    if (recent >= MAX_STARTS_PER_HOUR && oldest) {
      throw new ProblemException('RATE_LIMITED', { retryAfterSeconds: Math.ceil((oldest.getTime() + HOUR - now.getTime()) / 1000) });
    }
  }

  /** Processes the next pending audit. Returns false when there was none to finish. */
  async processNext(): Promise<boolean> {
    try {
      return await this.jobs.runOne('refcheck_iniciar_auditoria', (job) => this.process(job));
    } finally {
      // Covers every way a job can end, including the deadline.
      await this.jobs.transaction((db) => db.$executeRaw`DELETE FROM grupo2.audit_inputs i USING grupo2.jobs j
        WHERE j.id=i.job_id AND j.status IN ('succeeded','failed')`);
    }
  }

  private async process(job: Lease) {
    if (!this.analyzer) throw new ProblemException('DEPENDENCY_UNAVAILABLE');
    const [input] = await this.jobs.transaction((db) => db.$queryRaw<{ label: string | null; styleHint: StyleHint; text: string }[]>`
      SELECT label, style_hint AS "styleHint", text FROM grupo2.audit_inputs WHERE job_id=${job.id}`);
    if (!input) throw new Error('The job has no input');
    const entries = segment(input.text).map((rawText, index) => ({ id: randomUUID(), position: index + 1, rawText }));
    const report = async (completed: number) => {
      // A recovered job starts over, and the queue rejects progress that goes back.
      if (!(await this.jobs.renew(job, Math.max(completed, job.completed), entries.length))) throw new Error('Another worker has this job');
    };
    await report(0);
    await this.analyzer.analyze(entries, input.styleHint, report);

    return async (db: Sql) => {
      const auditId = randomUUID();
      const now = this.clock();
      await db.$executeRaw`INSERT INTO grupo2.audits(id,owner,job_id,label,style_hint,source_kind,version,citation_applicable,created,updated,expires)
        VALUES(${auditId},${job.owner},${job.id},${input.label},${input.styleHint},'pasted_references',1,false,${now},${now},${new Date(now.getTime() + AUDIT_LIFETIME)})`;
      await db.$executeRaw`INSERT INTO grupo2.audit_references(audit_id,position,id,raw_text)
        SELECT ${auditId}, e.position, e.id, e."rawText" FROM jsonb_to_recordset(${JSON.stringify(entries)}::jsonb) AS e(position int, id text, "rawText" text)`;
      return auditId;
    };
  }
}
