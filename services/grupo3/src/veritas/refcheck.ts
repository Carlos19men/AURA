import { readFileSync } from 'node:fs';
import { Injectable } from '@nestjs/common';
import { validator } from '../contracts.js';
import { refCheckStamp } from '../shared/access.js';
import { Fault } from '../shared/http.js';
import { readJson, timedRead, validPathId, type ScopedGet } from '../shared/provider-read.js';
import { uniqueCitationDois } from './documents.js';
import type { Extraction } from './extraction.js';
import { VeritasReview } from './review.js';
import { normalizeDoi, type Send } from './providers.js';

// Only AURA can bind a completed audit to this student and draft.
type Consent = {
  ownerId: string;
  draftId: string;
  scope: 'refcheck:read';
  purpose: 'veritas';
  operationId: string;
  auditId: string;
  version: number;
  expiresAt: number;
  signal: AbortSignal;
};
type Reader = {
  authorize(ownerId: string, documentId: string, scope: 'refcheck:read'): Promise<Consent | null>;
  operation(id: string, signal: AbortSignal): Promise<unknown>;
  audit(id: string, signal: AbortSignal): Promise<unknown>;
  references(id: string, query: { limit: number; cursor?: string }, signal: AbortSignal): Promise<unknown>;
};
// A stamp identifies the approved revision. It never authorizes a read on its own.
@Injectable()
export class RefCheck {
  forStudent?(ownerId: string, stamp: string, signal: AbortSignal): Reader | null;
}

type Binding = { stamp: string; signal: AbortSignal };
type Result<T> = { data: T; meta: { completeness: string; missingFields: string[]; warnings: string[] } };
type Operation = {
  operationId: string;
  kind: string;
  status: string;
  expiresAt: string;
  resultRefs: { kind: string; resourceId: string }[];
};
type Audit = {
  auditId: string;
  ownerId: string;
  access: string;
  version: number;
  expiresAt: string;
  summary: { total: number };
  sourceCoverage: { source: string; state: string; basis: string | null; dataAsOf: string | null }[];
};
type Reference = {
  referenceId: string;
  version: number;
  status: string;
  duplicateOf: string | null;
  parsed: { doi: string | null };
  needsManualReview: boolean;
  discrepancies: unknown[];
  matchedRecord: { record: { doi: string | null }; retrievedAt: string; source: string } | null;
};
type Page = { items: Reference[]; page: { nextCursor: string | null } };
const api = JSON.parse(
  readFileSync(new URL('../../../../contracts/grupo2/refcheck.openapi.json', import.meta.url), 'utf8'),
);
function result<T>(path: string): (input: unknown) => input is Result<T> {
  const get = api.paths['/api/v1/refcheck/' + path].get;
  return validator<Result<T>>(
    get.responses['200'].content['application/json'].schema,
    api.components.schemas,
  );
}
const validOperation = result<Operation>('operaciones/{operationId}');
const validAudit = result<Audit>('auditorias/{auditId}');
const validPage = result<Page>('auditorias/{auditId}/referencias');
const stop = (status: number) => new Fault(status, 'CONFIRM_INDEPENDENT_REVIEW');

// A manual catalog is partial even when it was consulted. Never infer coverage from warning text.
function catalogCoverage({ data, meta }: Result<Audit>) {
  const states = new Map(data.sourceCoverage.map((entry) => [entry.source, entry]));
  const local = states.get('sib_local');
  if (
    data.sourceCoverage.length !== 3 ||
    states.get('crossref')?.state !== 'used' ||
    states.get('openalex')?.state !== 'used' ||
    !local
  )
    throw stop(409);
  const fields = meta.missingFields;
  if (
    meta.completeness === 'complete' &&
    !fields.length &&
    local.state === 'used' &&
    local.basis === 'library_sync' &&
    local.dataAsOf
  )
    return 'synced';
  if (meta.completeness !== 'partial') throw stop(409);
  const onlyLocal = fields.length === 1 && fields[0] === 'sourceCoverage.sib_local';
  if (onlyLocal && local.state === 'used' && local.basis === 'manual_load' && local.dataAsOf) return 'manual';
  // The first RC-03 server omitted the field name for an unconfigured local index.
  const warningOnly = !fields.length && meta.warnings.length === 1;
  if (local.state !== 'used' && !local.basis && !local.dataAsOf && (onlyLocal || warningOnly))
    return 'missing';
  throw stop(409);
}

// The platform supplies a consent resolver and a transport scoped to one owner.
export function refCheckReader(authorize: Reader['authorize'], get: ScopedGet): Reader {
  const failure = (status: number) => stop([401, 403].includes(status) ? 403 : 503);
  const root = (id: string) => '/api/v1/refcheck/auditorias/' + encodeURIComponent(id);
  return {
    authorize,
    operation(id, signal) {
      return readJson(get, '/api/v1/refcheck/operaciones/' + encodeURIComponent(id), signal, failure);
    },
    audit(id, signal) {
      return readJson(get, root(id), signal, failure);
    },
    references(id, { limit, cursor }, signal) {
      const query = new URLSearchParams({ limit: String(limit) });
      if (cursor) query.set('cursor', cursor);
      return readJson(get, root(id) + '/referencias?' + query, signal, failure);
    },
  };
}

function doi(raw?: string | null) {
  try {
    return raw ? normalizeDoi(raw) : null;
  } catch {
    return null;
  }
}
function match(dois: readonly (string | null)[], items: Reference[]) {
  return dois.map((id) => {
    if (!id) return null;
    const matches = items.filter((r) => doi(r.matchedRecord?.record.doi) === id || doi(r.parsed.doi) === id);
    const item = matches[0];
    if (
      !item ||
      matches.length !== 1 ||
      item.status !== 'verified' ||
      item.needsManualReview ||
      item.discrepancies.length ||
      item.duplicateOf ||
      items.some((r) => r.duplicateOf === item.referenceId)
    )
      return null;
    const source = item.matchedRecord;
    if (!source || doi(source.record.doi) !== id || (item.parsed.doi !== null && doi(item.parsed.doi) !== id))
      return null;
    return {
      doi: id,
      referenceId: item.referenceId,
      version: item.version,
      source: source.source,
      retrievedAt: source.retrievedAt,
    };
  });
}

async function readAudit(
  ownerId: string,
  documentId: string,
  citations: readonly string[],
  reader: Reader,
  now?: number,
  binding?: Binding,
) {
  if (!ownerId.trim() || !documentId.trim() || citations.length > 100) throw stop(422);
  const dois = uniqueCitationDois(citations);
  if (!dois.some(Boolean)) throw stop(409);
  async function authorize() {
    let consent;
    try {
      consent = await reader.authorize(ownerId, documentId, 'refcheck:read');
    } catch (error) {
      throw stop(error instanceof Fault && [401, 403].includes(error.status) ? 403 : 503);
    }
    if (!consent?.signal || !Number.isFinite(consent.expiresAt)) throw stop(403);
    return consent;
  }
  let grant = await authorize();
  const { auditId, version, operationId, signal: permission } = grant;
  let approvedUntil = grant.expiresAt;
  if (
    !Number.isSafeInteger(version) ||
    version < 1 ||
    [auditId, operationId].some((id) => typeof id !== 'string' || id.length > 128 || !validPathId(id))
  )
    throw stop(409);
  if (binding && refCheckStamp(grant) !== binding.stamp) throw stop(409);
  let signal = binding ? AbortSignal.any([binding.signal, permission]) : permission;
  let expiresAt = Infinity;
  const check = () => {
    const time = now ?? Date.now();
    approvedUntil = Math.min(approvedUntil, grant.expiresAt);
    if (
      signal.aborted ||
      grant.signal.aborted ||
      grant.ownerId !== ownerId ||
      grant.draftId !== documentId ||
      grant.scope !== 'refcheck:read' ||
      grant.purpose !== 'veritas' ||
      grant.auditId !== auditId ||
      grant.version !== version ||
      grant.operationId !== operationId ||
      !(approvedUntil > time)
    )
      throw stop(403);
    if (!(expiresAt > time)) throw stop(409);
  };
  // The earliest deadline also applies while waiting for a page, consent refresh or external lookup.
  function whileValid<T>(work: (active: AbortSignal) => Promise<T>) {
    check();
    const remaining = Math.min(approvedUntil, expiresAt) - (now ?? Date.now());
    return timedRead(work, signal, Math.min(remaining, 2_147_483_647), () =>
      stop(approvedUntil <= expiresAt ? 403 : 409),
    ).finally(check);
  }
  function read(fn: (active: AbortSignal) => Promise<unknown>) {
    return whileValid(async (active) => {
      try {
        return await fn(active);
      } catch (error) {
        throw stop(error instanceof Fault && [401, 403].includes(error.status) ? 403 : 503);
      }
    });
  }
  // Until a longer-lived platform receipt is agreed, require G2's own completion proof.
  const job = await read((active) => reader.operation(operationId, active));
  if (!validOperation(job)) throw stop(503);
  if (
    job.meta.completeness !== 'complete' ||
    job.meta.missingFields.length ||
    job.data.operationId !== operationId ||
    job.data.kind !== 'refcheck_iniciar_auditoria' ||
    job.data.status !== 'succeeded' ||
    !job.data.resultRefs.some((ref) => ref.kind === 'audit' && ref.resourceId === auditId)
  )
    throw stop(409);
  expiresAt = Date.parse(job.data.expiresAt);

  let coverage: ReturnType<typeof catalogCoverage> | undefined;
  async function header() {
    const response = await read((active) => reader.audit(auditId, active));
    if (!validAudit(response)) throw stop(503);
    const { data } = response;
    if (data.ownerId !== ownerId || data.access !== 'owner') throw stop(403);
    expiresAt = Math.min(expiresAt, Date.parse(data.expiresAt));
    check();
    if (data.auditId !== auditId || data.version !== version || data.summary.total > 300) throw stop(409);
    const current = catalogCoverage(response);
    if (coverage && coverage !== current) throw stop(409);
    coverage = current;
    return data.summary.total;
  }
  const total = await header();
  const refs: Reference[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    const query = { limit: 50, ...(cursor ? { cursor } : {}) };
    const response = await read((active) => reader.references(auditId, query, active));
    if (!validPage(response)) throw stop(503);
    const { meta, data } = response;
    if (meta.completeness !== 'complete' || meta.missingFields.length || data.items.length > 50)
      throw stop(409);
    refs.push(...data.items);
    cursor = data.page.nextCursor;
    if (cursor !== null) {
      if (!cursor.trim() || cursors.has(cursor) || !data.items.length || refs.length >= total)
        throw stop(409);
      cursors.add(cursor);
    }
  } while (cursor !== null);
  // A notification can be delayed. Refresh central consent and the version missing from ReferencePage.
  async function recheck() {
    grant = await whileValid(authorize);
    if (grant.signal !== permission) signal = AbortSignal.any([signal, grant.signal]);
    if ((await header()) !== total) throw stop(409);
    return coverage;
  }
  if (refs.length !== total || new Set(refs.map((r) => r.referenceId)).size !== total) throw stop(409);
  await recheck();
  const links = match(dois, refs);
  if (!links.some(Boolean)) throw stop(409);
  return { result: { auditId, version, links }, whileValid, check, recheck };
}

// The preview exposes only the minimal handoff, never the authorization or the full records.
export async function refCheckLinks(...args: Parameters<typeof readAudit>) {
  return (await readAudit(...args)).result;
}

// A change or withdrawal during metadata lookup invalidates the whole result.
export async function reviewWithRefCheck(
  ownerId: string,
  documentId: string,
  draft: Extraction,
  reader: Reader,
  send: Send,
  options: { now?: number; binding?: Binding; review?: VeritasReview; includeRelated?: boolean } = {},
) {
  const { result, whileValid, check, recheck } = await readAudit(
    ownerId,
    documentId,
    draft.citations,
    reader,
    options.now,
    options.binding,
  );
  const keys = result.links.map((link) => link && { doi: link.doi });
  const review = await whileValid((signal) => {
    const authorized: Send = (url, init) => {
      check();
      return send(url, { ...init, signal: init.signal ? AbortSignal.any([signal, init.signal]) : signal });
    };
    return (options.review ?? new VeritasReview()).analyze(draft, keys, authorized, options.includeRelated);
  });
  const coverage = await recheck();
  if (coverage !== 'synced') {
    review.partial = true;
    review.warnings.push(
      coverage === 'manual'
        ? 'RefCheck consultó un catálogo local de carga manual. La cobertura es parcial.'
        : 'RefCheck no consultó el catálogo local de la UCAB. La cobertura es parcial.',
    );
    if (review.missingFields.length < 100) review.missingFields.push('refcheck.sourceCoverage.sib_local');
  }
  return review;
}
