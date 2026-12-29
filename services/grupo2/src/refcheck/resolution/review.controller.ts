import { Controller, Get, Inject, Put } from '@nestjs/common';
import { type Sql, unavailable } from '../../operations/database.js';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { type Call, CurrentCall, Operation } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';
import { WriteExecutor } from '../../shared/write-executor.js';
import type { Analysis, ReferenceResult } from '../analysis/analysis.js';
import { bibliography } from '../export/bibliography.js';
import { resolveReference, type ResolutionInput } from './resolve.js';

type Diagnosis = Omit<ReferenceResult, 'position' | 'referenceId' | 'rawText'>;
type Entry = { id: string; position: number; raw_text: string; diagnosis: Diagnosis | null };
const missing = () => new ProblemException('RESOURCE_NOT_FOUND');

function restore(row: Entry): ReferenceResult {
  // RC-01 allowed a snapshot without diagnoses. Do not invent one during a read.
  if (!row.diagnosis) return unavailable();
  return { ...row.diagnosis, referenceId: row.id, position: row.position, rawText: row.raw_text };
}

@Controller('auditorias/:auditId')
export class ReviewController {
  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(WriteExecutor) private readonly writes: WriteExecutor,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @Get('bibliografia')
  @Operation('refcheck_exportar_bibliografia')
  async export(@CurrentCall() call: Call) {
    const { auditId } = call.input.path;
    if (!auditId) throw missing();
    // One statement takes one snapshot, including the version used to format these rows.
    const rows = await this.jobs.transaction(db => db.$queryRaw<(Entry & { version: number })[]>`
      SELECT a.version, r.id, r.position, r.raw_text, r.diagnosis
      FROM grupo2.audits a JOIN grupo2.audit_references r ON r.audit_id = a.id
      WHERE a.id=${auditId} AND a.owner=${call.actor.subject} AND a.expires>${this.clock()}
      ORDER BY r.position`);
    if (!rows[0]) throw missing();
    return bibliography(auditId, rows[0].version, call.input.query.style, rows.map(restore));
  }

  @Put('referencias/:referenceId/resolucion')
  @Operation('refcheck_resolver_referencia')
  decide(@CurrentCall() call: Call) {
    const { auditId, referenceId } = call.input.path;
    if (!auditId || !referenceId) throw missing();
    const owner = call.actor.subject;
    return this.writes.execute<ReferenceResult>(call, {
      authorizeReplay: async ({ db }) => {
        if (!db) return unavailable();
        const rows = await db.$queryRaw<{ id: string }[]>`
          SELECT r.id FROM grupo2.audits a JOIN grupo2.audit_references r ON r.audit_id=a.id
          WHERE a.id=${auditId} AND a.owner=${owner} AND a.expires>${this.clock()} AND r.id=${referenceId}`;
        if (!rows.length) throw missing();
      },
      apply: ({ db }) => {
        if (!db) return unavailable();
        return this.save(db, auditId, referenceId, owner, call.input.body as ResolutionInput);
      },
    });
  }

  private async save(db: Sql, auditId: string, id: string, owner: string, input: ResolutionInput) {
    const now = this.clock();
    // Lock the parent first. Edits to different references must not lose a summary update.
    const [audit] = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM grupo2.audits WHERE id=${auditId} AND owner=${owner} AND expires>${now} FOR UPDATE`;
    if (!audit) throw missing();
    const [row] = await db.$queryRaw<Entry[]>`
      SELECT id, position, raw_text, diagnosis FROM grupo2.audit_references
      WHERE audit_id=${auditId} AND id=${id} FOR UPDATE`;
    if (!row) throw missing();
    const result = resolveReference(restore(row), input);
    await db.$executeRaw`UPDATE grupo2.audit_references SET diagnosis =
      ${JSON.stringify(result)}::jsonb - 'position' - 'referenceId' - 'rawText'
      WHERE audit_id=${auditId} AND id=${id}`;

    const groups = await db.$queryRaw<{ status: ReferenceResult['status']; n: number; manual: number }[]>`
      SELECT diagnosis->>'status' AS status, count(*)::int AS n,
        count(*) FILTER (WHERE (diagnosis->>'needsManualReview')::boolean)::int AS manual
      FROM grupo2.audit_references WHERE audit_id=${auditId} GROUP BY diagnosis->>'status'`;
    const summary: Analysis['summary'] = {
      total: 0, needsManualReview: 0,
      byStatus: { verified: 0, with_discrepancies: 0, wrong_doi: 0, doubtful: 0,
        not_found: 0, unverifiable: 0, duplicate: 0 },
    };
    for (const group of groups) {
      if (!Object.hasOwn(summary.byStatus, group.status)) return unavailable();
      summary.byStatus[group.status] = group.n;
      summary.total += group.n;
      summary.needsManualReview += group.manual;
    }
    const expires = new Date(now.getTime() + 90 * 86400_000);
    const count = await db.$executeRaw`UPDATE grupo2.audits
      SET version=version+1, updated=${now}, expires=${expires},
        analysis=jsonb_set(analysis, '{summary}', ${JSON.stringify(summary)}::jsonb)
      WHERE id=${auditId} AND analysis IS NOT NULL`;
    if (count !== 1) return unavailable();
    return result;
  }
}
