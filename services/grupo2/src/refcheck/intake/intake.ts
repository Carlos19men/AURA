import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Sql } from '../../operations/database.js';
import { Jobs, type Lease } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import type { Call } from '../../shared/http.js';
import { PartialResult } from '../../shared/envelope.js';
import { ProblemException } from '../../shared/problem.js';
import { crossCheck, inspectCitations } from '../citations/check.js';
import { DOCUMENT_READER, type DocumentReader, type Selection, splitDocument } from '../documents/reader.js';
import { AuditAccess } from '../shares/access.js';
import { REFERENCE_ANALYZER, type ReferenceAnalyzer, type StyleHint } from './analyzer.js';
import { segment } from './segment.js';

const HOUR = 60 * 60 * 1000;
const MAX_STARTS_PER_HOUR = 5;
const AUDIT_LIFETIME = 90 * 24 * HOUR;

interface AuditInput {
  label: string | null;
  styleHint: StyleHint;
  source: { kind: 'pasted_references'; text: string } | Selection;
}

/** Serializes the starts of one student, and a deletion of all their data with them. */
export const lockIntake = (db: Sql, owner: string) =>
  db.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${`refcheck-intake:${owner}`}, 0))`;

@Injectable()
export class AuditIntake {
  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(REFERENCE_ANALYZER) private readonly analyzer: ReferenceAnalyzer | null,
    @Inject(DOCUMENT_READER) private readonly documents: DocumentReader | null,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(AuditAccess) private readonly access: AuditAccess,
  ) {}

  async citations(call: Call) {
    const id = call.input.path.auditId;
    if (!id) throw new ProblemException('RESOURCE_NOT_FOUND');
    const [row] = await this.access.read(call, (db, { subject, email }) => db.$queryRaw<{ citations: (ReturnType<typeof crossCheck> & { incomplete?: boolean }) | null }[]>`
      SELECT a.citations FROM grupo2.readable_audits(${subject}::text,${email}::text,${this.clock()}::timestamptz) x
      JOIN grupo2.audits a ON a.id=x.audit_id WHERE a.id=${id}`);
    if (!row) throw new ProblemException('RESOURCE_NOT_FOUND');
    // Legacy RC-01 rows were all pasted lists.
    if (!row.citations) return crossCheck(null, 'unknown', []);
    const { incomplete, ...report } = row.citations;
    if (report.truncated) return new PartialResult(report, ['Se alcanzó el límite de 5000 citas. Revisar las referencias sin citar.']);
    if (report.applicable && incomplete !== false) {
      return new PartialResult(report, ['Cruce parcial. Revisar posibles citas ambiguas o formatos no reconocidos.']);
    }
    return report;
  }

  async start(call: Call) {
    const { label, styleHint, source } = call.input.body as AuditInput;
    if (!this.analyzer) throw new ProblemException('DEPENDENCY_UNAVAILABLE');
    const selection = source.kind === 'google_docs' ? source : null;
    if (selection) {
      if (!this.documents) throw new ProblemException('DEPENDENCY_UNAVAILABLE');
      await this.documents.authorize(call.actor.subject, selection);
    }
    const text = source.kind === 'pasted_references' ? source.text : null;
    if (text !== null && !text.trim()) throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', { errors: [{ path: '/source/text', message: 'must not be blank' }] });
    return this.jobs.enqueue(call, null, async (db, id) => {
      await this.admit(db, call.actor.subject, id);
      await db.$executeRaw`INSERT INTO grupo2.audit_inputs(job_id,label,style_hint,text,selection)
        VALUES(${id},${label},${styleHint},${text},${selection ? JSON.stringify(selection) : null}::jsonb)`;
    });
  }

  /** Applies the limits of a student to a new job. The lock makes simultaneous starts count each other. */
  private async admit(db: Sql, owner: string, id: string) {
    const now = this.clock();
    await lockIntake(db, owner);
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
    const [input] = await this.jobs.transaction((db) => db.$queryRaw<{ label: string | null; styleHint: StyleHint; text: string | null; selection: Selection | null }[]>`
      SELECT label, style_hint AS "styleHint", text, selection FROM grupo2.audit_inputs WHERE job_id=${job.id}`);
    if (!input) throw new Error('The job has no input');
    const { selection } = input;
    const reader = this.documents;
    if (selection && !reader) throw new ProblemException('DEPENDENCY_UNAVAILABLE');
    const document = selection && reader ? splitDocument(await reader.read(job.owner, selection)) : null;
    const entries = segment(document?.bibliography ?? input.text ?? '').map((rawText, index) => ({ id: randomUUID(), position: index + 1, rawText }));
    const report = async (completed: number) => {
      if (selection && reader) await reader.authorize(job.owner, selection);
      // A recovered job starts over, and the queue rejects progress that goes back.
      if (!(await this.jobs.renew(job, Math.max(completed, job.completed), entries.length))) throw new Error('Another worker has this job');
    };
    await report(0);
    const { results, ...analysis } = await this.analyzer.analyze(entries, input.styleHint, report);
    if (results.length !== entries.length || results.some((result, i) => result.referenceId !== entries[i]?.id)) {
      throw new Error('Analysis does not match input');
    }

    const { report: citations, incomplete } = inspectCitations(document?.body ?? null, analysis.detectedStyle, results);
    if (selection && reader) await reader.authorize(job.owner, selection);
    const missing = citations.applicable ? citations.citationsWithoutReference.reduce((sum, item) => sum + item.occurrences, 0) : null;
    const uncited = citations.applicable ? citations.uncitedReferences.length : null;
    return async (db: Sql) => {
      const auditId = randomUUID();
      const now = this.clock();
      await db.$executeRaw`INSERT INTO grupo2.audits(id,owner,job_id,label,style_hint,source_kind,version,analysis,
          citations,citation_applicable,citations_without_reference,uncited_references,created,updated,expires)
        VALUES(${auditId},${job.owner},${job.id},${input.label},${input.styleHint},${selection ? 'google_docs' : 'pasted_references'},
          1,${JSON.stringify(analysis)}::jsonb,${JSON.stringify({ ...citations, incomplete })}::jsonb,${citations.applicable},${missing}::int,${uncited}::int,
          ${now},${now},${new Date(now.getTime() + AUDIT_LIFETIME)})`;
      await db.$executeRaw`INSERT INTO grupo2.audit_references(audit_id,position,id,raw_text,diagnosis)
        SELECT ${auditId}, (r->>'position')::int, r->>'referenceId', r->>'rawText',
          r - 'position' - 'referenceId' - 'rawText'
        FROM jsonb_array_elements(${JSON.stringify(results)}::jsonb) AS r`;
      return auditId;
    };
  }
}
