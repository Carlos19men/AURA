import { readFileSync } from 'node:fs';
import { validator } from '../contracts.js';
import { Fault } from '../shared/http.js';
import { readJson, validPathId, type ScopedGet } from '../shared/provider-read.js';
import { uniqueCitationDois } from './documents.js';
import type { Extraction } from './extraction.js';
import { VeritasReview } from './review.js';
import { normalizeDoi, type Send } from './providers.js';

// Simulation of an AURA adapter. Only AURA can bind a completed audit to this student and draft.
type Consent = {
  auditId: string;
  version: number;
  completed: boolean;
  expiresAt: number;
  signal: AbortSignal;
};
type Reader = {
  authorize(ownerId: string, documentId: string, scope: 'refcheck:read'): Promise<Consent | null>;
  audit(id: string, signal: AbortSignal): Promise<unknown>;
  references(id: string, query: { limit: number; cursor?: string }, signal: AbortSignal): Promise<unknown>;
};
type Result<T> = { data: T; meta: { completeness: string; missingFields: string[] } };
type Audit = {
  auditId: string;
  ownerId: string;
  access: string;
  version: number;
  expiresAt: string;
  summary: { total: number };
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
  const get = api.paths['/api/v1/refcheck/auditorias/{auditId}' + path].get;
  return validator<Result<T>>(
    get.responses['200'].content['application/json'].schema,
    api.components.schemas,
  );
}
const validAudit = result<Audit>('');
const validPage = result<Page>('/referencias');
const stop = (status: number) => new Fault(status, 'CONFIRM_INDEPENDENT_REVIEW');

// Only a simulated platform supplies a consent resolver and an owner-scoped HTTP transport.
export function refCheckReader(authorize: Reader['authorize'], get: ScopedGet): Reader {
  const failure = (status: number) => stop([401, 403].includes(status) ? 403 : 503);
  const root = (id: string) => '/api/v1/refcheck/auditorias/' + encodeURIComponent(id);
  return {
    authorize,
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
function match(citations: readonly string[], items: Reference[]) {
  return uniqueCitationDois(citations).map((id) => {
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
) {
  if (!ownerId.trim() || !documentId.trim() || citations.length > 100) throw stop(422);
  const grant = await reader.authorize(ownerId, documentId, 'refcheck:read').catch((error) => {
    throw stop(error instanceof Fault && [401, 403].includes(error.status) ? 403 : 503);
  });
  if (!grant) throw stop(403);
  const { auditId, version, signal } = grant;
  let expiresAt = Infinity;
  const check = () => {
    if (signal.aborted || !(grant.expiresAt > (now ?? Date.now()))) throw stop(403);
    if (
      !grant.completed ||
      !validPathId(auditId) ||
      auditId.length > 128 ||
      !(expiresAt > (now ?? Date.now()))
    )
      throw stop(409);
  };
  async function read(fn: () => Promise<unknown>) {
    check();
    let response;
    try {
      response = await fn();
    } catch (error) {
      if (signal.aborted || (error instanceof Fault && [401, 403].includes(error.status))) throw stop(403);
      throw stop(503);
    }
    check();
    return response;
  }
  async function header() {
    const response = await read(() => reader.audit(auditId, signal));
    if (!validAudit(response)) throw stop(503);
    const { data, meta } = response;
    if (data.ownerId !== ownerId || data.access !== 'owner') throw stop(403);
    expiresAt = Date.parse(data.expiresAt);
    check();
    // G2 can report missing local catalog coverage on an otherwise completed audit.
    if (
      data.auditId !== auditId ||
      data.version !== version ||
      data.summary.total > 300 ||
      meta.missingFields.some((field) => field !== 'sourceCoverage.sib_local')
    )
      throw stop(409);
    return data.summary.total;
  }
  const total = await header();
  const refs: Reference[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    const query = { limit: 50, ...(cursor ? { cursor } : {}) };
    const response = await read(() => reader.references(auditId, query, signal));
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
  // ReferencePage carries no audit version. Discard the whole read if the version changed.
  if (
    refs.length !== total ||
    new Set(refs.map((r) => r.referenceId)).size !== total ||
    (await header()) !== total
  )
    throw stop(409);
  const links = match(citations, refs);
  if (!links.some(Boolean)) throw stop(409);
  async function recheck() {
    if ((await header()) !== total) throw stop(409);
  }
  return { result: { auditId, version, links }, signal, check, recheck };
}

// The preview exposes only the minimal handoff, never the authorization or the full records.
export async function refCheckLinks(...args: Parameters<typeof readAudit>) {
  return (await readAudit(...args)).result;
}

// Local opt-in path. A change or withdrawal during metadata lookup invalidates the whole result.
export async function reviewWithRefCheck(
  ownerId: string,
  documentId: string,
  draft: Extraction,
  reader: Reader,
  send: Send,
  now?: number,
) {
  const { result, signal, check, recheck } = await readAudit(
    ownerId,
    documentId,
    draft.citations,
    reader,
    now,
  );
  const keys = result.links.map((link) => link && { doi: link.doi });
  const authorized: Send = (url, init) => {
    check();
    return send(url, { ...init, signal: init.signal ? AbortSignal.any([signal, init.signal]) : signal });
  };
  const review = await new VeritasReview().analyze(draft, keys, authorized).finally(check);
  await recheck();
  return review;
}
