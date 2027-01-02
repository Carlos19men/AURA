import { Inject, Injectable } from '@nestjs/common';
import { unavailable } from '../../operations/database.js';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { decodeCursor, encodeCursor } from '../../shared/cursor.js';
import { PartialResult } from '../../shared/envelope.js';
import type { Call } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';
import type { Analysis } from '../analysis/analysis.js';
import { type Entry, restore } from '../analysis/stored.js';
import { AuditAccess } from '../shares/access.js';
import { presentShare, type ShareRow } from '../shares/share.js';

interface AuditRow {
  id: string;
  owner: string;
  label: string | null;
  version: number;
  source_kind: 'pasted_references' | 'google_docs';
  citation_applicable: boolean;
  citations_without_reference: number | null;
  uncited_references: number | null;
  created: Date;
  updated: Date;
  expires: Date;
  analysis: Omit<Analysis, 'results'> | null;
  access: 'owner' | 'shared_read';
  // Null for a recipient, who must not learn who else has access.
  shares: ShareRow[] | null;
}

type Diagnosed = AuditRow & { analysis: NonNullable<AuditRow['analysis']> };

const LOCAL_INDEX_UNUSED = 'En las auditorías sin consulta al catálogo local, una obra puede figurar como not_found sin haberse contrastado.';
const LOCAL_INDEX_MANUAL = 'El catálogo local de carga manual tiene cobertura parcial. Una obra local puede faltar aunque exista.';
const UNDIAGNOSED_OMITTED = 'Se omiten auditorías anteriores al análisis de referencias. Para verlas hay que iniciar una auditoría nueva.';
const NO_VERIFIED_EMAIL = 'No hay un correo institucional verificado para esta identidad. Puede haber auditorías compartidas que no se muestran.';

const isDiagnosed = (row: AuditRow): row is Diagnosed => row.analysis !== null;

// Use the coverage recorded at publication, even if the catalog has changed since then.
function withCoverage<T>(data: T, rows: Diagnosed[], omitted = false) {
  const warnings = new Set<string>();
  for (const { analysis } of rows) {
    const local = analysis.sourceCoverage.find(({ source }) => source === 'sib_local');
    if (local?.state !== 'used') warnings.add(LOCAL_INDEX_UNUSED);
    else if (local.basis === 'manual_load') warnings.add(LOCAL_INDEX_MANUAL);
  }
  const missingFields = warnings.size ? ['sourceCoverage.sib_local'] : [];
  if (omitted) warnings.add(UNDIAGNOSED_OMITTED);
  return warnings.size ? new PartialResult(data, [...warnings], missingFields) : data;
}

function present(row: Diagnosed, now: Date) {
  const { detectedStyle, summary, sourceCoverage, scoring } = row.analysis;
  return {
    auditId: row.id,
    ownerId: row.owner,
    access: row.access,
    label: row.label,
    version: row.version,
    createdAt: row.created.toISOString(),
    updatedAt: row.updated.toISOString(),
    expiresAt: row.expires.toISOString(),
    sourceKind: row.source_kind,
    detectedStyle,
    summary,
    sourceCoverage,
    citationCheck: {
      applicable: row.citation_applicable,
      citationsWithoutReference: row.citations_without_reference,
      uncitedReferences: row.uncited_references,
    },
    scoring,
    shares: (row.shares ?? []).map((share) => presentShare(share, now)),
  };
}

const staleCursor = () =>
  new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', { errors: [{ path: '/cursor', message: 'no corresponde a este listado o la auditoría cambió' }] });

/** Splits a cursor position at the first separator. The client can alter it, so each part is checked. */
function positionOf(listing: unknown, cursor: string, pattern: RegExp): [string, string] {
  const [, first, second] = pattern.exec(decodeCursor(listing, cursor)) ?? [];
  if (first === undefined || second === undefined) throw staleCursor();
  return [first, second];
}

/** Reads published audits. Every query joins `readable_audits`, which admits the owner and the active recipients. */
@Injectable()
export class AuditReader {
  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(AuditAccess) private readonly access: AuditAccess,
  ) {}

  async list(call: Call) {
    const { subject } = call.actor;
    const { relation = 'owned', cursor } = call.input.query;
    const limit = Number(call.input.query.limit);
    const listing = [call.operationId, subject, relation];
    let updated: Date | null = null;
    let id: string | null = null;
    if (typeof cursor === 'string') {
      const [instant, lastId] = positionOf(listing, cursor, /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)\|([\w-]{1,128})$/);
      updated = new Date(instant);
      id = lastId;
      if (Number.isNaN(updated.getTime())) throw staleCursor();
    }
    const shared = relation === 'shared_with_me';
    const email = shared ? await this.access.emailOf(subject) : null;
    if (shared && !email) return new PartialResult({ items: [], page: { nextCursor: null } }, [NO_VERIFIED_EMAIL]);
    let now = this.clock();

    const rows = await this.jobs.transaction((db) => db.$queryRaw<AuditRow[]>`
      SELECT a.id, a.owner, a.label, a.version, a.source_kind, a.citation_applicable, a.citations_without_reference, a.uncited_references,
        a.created, a.updated, a.expires, a.analysis, x.access, CASE WHEN x.access='owner' THEN
        (SELECT jsonb_agg(s ORDER BY s.created, s.id) FROM grupo2.audit_shares s WHERE s.audit_id=a.id) END AS shares
      FROM grupo2.readable_audits(${subject}::text,${email}::text,${now = this.clock()}::timestamptz) x JOIN grupo2.audits a ON a.id=x.audit_id
      WHERE x.access=${shared ? 'shared_read' : 'owner'}
        AND (${id}::text IS NULL OR (a.updated, a.id) < (${updated}::timestamptz, ${id}::text))
      ORDER BY a.updated DESC, a.id DESC LIMIT ${limit + 1}`);
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const nextCursor = rows.length > limit && last ? encodeCursor(listing, `${last.updated.toISOString()}|${last.id}`) : null;
    const diagnosed = page.filter(isDiagnosed);
    const result = { items: diagnosed.map((row) => present(row, now)), page: { nextCursor } };
    return withCoverage(result, diagnosed, diagnosed.length !== page.length);
  }

  async detail(call: Call) {
    // Read with each query: a share can end while the address of its recipient is being verified.
    let now = this.clock();
    const [row] = await this.access.read(call, (db, { subject, email }) => db.$queryRaw<AuditRow[]>`
      SELECT a.id, a.owner, a.label, a.version, a.source_kind, a.citation_applicable, a.citations_without_reference, a.uncited_references,
        a.created, a.updated, a.expires, a.analysis, x.access, CASE WHEN x.access='owner' THEN
        (SELECT jsonb_agg(s ORDER BY s.created, s.id) FROM grupo2.audit_shares s WHERE s.audit_id=a.id) END AS shares
      FROM grupo2.readable_audits(${subject}::text,${email}::text,${now = this.clock()}::timestamptz) x JOIN grupo2.audits a ON a.id=x.audit_id
      WHERE a.id=${call.input.path.auditId}`);
    if (!row) throw new ProblemException('RESOURCE_NOT_FOUND');
    if (!isDiagnosed(row)) return unavailable();
    return withCoverage(present(row, now), [row]);
  }

  async references(call: Call) {
    const { auditId } = call.input.path;
    const { status = null, needsManualReview = null, cursor } = call.input.query;
    const limit = Number(call.input.query.limit);
    const listing = [call.operationId, call.actor.subject, auditId, status, needsManualReview];
    let expectedVersion: number | null = null;
    let after = 0;
    if (typeof cursor === 'string') {
      const [version, position] = positionOf(listing, cursor, /^(\d{1,9})\|(\d{1,3})$/);
      expectedVersion = Number(version);
      after = Number(position);
    }
    // One statement takes one snapshot, so the version always belongs to these references.
    const rows = await this.access.read(call, (db, { subject, email }) => db.$queryRaw<({ version: number; diagnosed: boolean } & (Entry | { id: null }))[]>`
      SELECT a.version, a.analysis IS NOT NULL AS diagnosed, r.id, r.position, r.raw_text, r.diagnosis
      FROM grupo2.readable_audits(${subject}::text,${email}::text,${this.clock()}::timestamptz) x
      JOIN grupo2.audits a ON a.id=x.audit_id LEFT JOIN LATERAL (
        SELECT id, position, raw_text, diagnosis FROM grupo2.audit_references
        WHERE audit_id=a.id AND position>${after}::int
          AND (${status}::text IS NULL OR diagnosis->>'status'=${status}::text)
          AND (${needsManualReview}::boolean IS NULL OR (diagnosis->>'needsManualReview')::boolean=${needsManualReview}::boolean)
        ORDER BY position LIMIT ${limit + 1}
      ) r ON true
      WHERE a.id=${auditId}
      ORDER BY r.position`);
    const [audit] = rows;
    if (!audit) throw new ProblemException('RESOURCE_NOT_FOUND');
    if (!audit.diagnosed) return unavailable();
    if (expectedVersion !== null && expectedVersion !== audit.version) throw staleCursor();
    const found = rows.flatMap((row) => (row.id === null ? [] : [restore(row)]));
    const items = found.slice(0, limit);
    const last = items.at(-1);
    return { items, page: { nextCursor: found.length > limit && last ? encodeCursor(listing, `${audit.version}|${last.position}`) : null } };
  }

  async reference(call: Call) {
    const { auditId, referenceId } = call.input.path;
    const [row] = await this.access.read(call, (db, { subject, email }) => db.$queryRaw<Entry[]>`
      SELECT r.id, r.position, r.raw_text, r.diagnosis
      FROM grupo2.readable_audits(${subject}::text,${email}::text,${this.clock()}::timestamptz) x
      JOIN grupo2.audits a ON a.id=x.audit_id JOIN grupo2.audit_references r ON r.audit_id=a.id
      WHERE a.id=${auditId} AND r.id=${referenceId}`);
    if (!row) throw new ProblemException('RESOURCE_NOT_FOUND');
    return restore(row);
  }
}
