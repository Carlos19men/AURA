// Test-only platform adapter. get() is the owner's transport, never a tutor session.
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const api = '/api/v1/refcheck';
const spec = JSON.parse(readFileSync(new URL('../../../../../contracts/grupo2/refcheck.openapi.json', import.meta.url), 'utf8'));
const ajv = addFormats(new Ajv2020({ strict: false }));
function validator(path) {
  const { schema } = spec.paths[api + path].get.responses[200].content['application/json'];
  return ajv.compile({ ...schema, components: spec.components });
}
const job = validator('/operaciones/{operationId}');
const header = validator('/auditorias/{auditId}');
const page = validator('/auditorias/{auditId}/referencias');

function ensure(condition) {
  if (!condition) throw new Error('reuse unavailable');
}

function doi(value) {
  const id = value?.trim().toLowerCase().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/, '');
  return id && id.length <= 255 && /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/.test(id) &&
    !id.split('/').some(part => part === '.' || part === '..') ? id : null;
}

// Count every mention, including a second appearance inside a multi-work citation.
// Only an unambiguous line with a DOI unique in the entire draft can request a link.
function draftDois(citations) {
  const counts = new Map();
  const candidates = new Set();
  for (const citation of citations) {
    const mentions = citation.match(/\b10\.\d{4,9}\/[-._;()/:a-z0-9]+/gi) ?? [];
    for (const raw of mentions) {
      const id = doi(raw.replace(/[.,;]+$/, ''));
      if (!id) continue;
      counts.set(id, (counts.get(id) ?? 0) + 1);
      if (mentions.length === 1 && citation.match(/\b10\.\d{4,9}\//g)?.length === 1) candidates.add(id);
    }
  }
  return new Set([...candidates].filter(id => counts.get(id) === 1));
}

async function interruptible(consent, timeout, work) {
  const deadline = new AbortController();
  const signal = AbortSignal.any([consent, deadline.signal]);
  signal.throwIfAborted();
  const timer = setTimeout(() => deadline.abort(), Math.min(timeout, 2_147_483_647));
  let cancel;
  const stopped = new Promise((_, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
  });
  try {
    // A transport may ignore its signal. Stop waiting even while decoding the body.
    return await Promise.race([stopped, Promise.resolve().then(() => {
      signal.throwIfAborted();
      return work(signal);
    })]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}

function project(entries, requested) {
  const counts = new Map();
  const duplicates = new Set(entries.map(ref => ref.duplicateOf));
  for (const ref of entries) {
    for (const id of new Set([doi(ref.parsed.doi), doi(ref.matchedRecord?.record.doi)])) {
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  const links = [];
  for (const ref of entries) {
    const match = ref.matchedRecord;
    const id = doi(match?.record.doi);
    if (!id || !requested.has(id) || counts.get(id) !== 1 || ref.status !== 'verified' ||
        ref.needsManualReview || ref.discrepancies.length || ref.duplicateOf || duplicates.has(ref.referenceId) ||
        (ref.parsed.doi !== null && doi(ref.parsed.doi) !== id)) continue;
    links.push({ referenceId: ref.referenceId, version: ref.version, doi: id,
      source: match.source, retrievedAt: match.retrievedAt });
  }
  return links;
}

export async function simulateReuse({ ownerId, draftId, auditId, version, citations }, platform) {
  const { grant, get, analyze, now } = platform;
  const path = api + '/auditorias/' + encodeURIComponent(auditId);
  const { operationId, signal: consent } = grant;
  let expiresAt = grant.expiresAt;
  function permission() {
    // A refreshed grant cannot extend a review already in flight.
    expiresAt = Math.min(expiresAt, grant.expiresAt);
    const remaining = expiresAt - now();
    ensure(platform.grant === grant && grant.signal === consent && !consent.aborted &&
      grant.operationId === operationId && typeof operationId === 'string' && operationId.trim() &&
      remaining > 0 && Number.isFinite(remaining) && grant.scope === 'refcheck:read' &&
      grant.purpose === 'veritas' && grant.ownerId === ownerId && grant.draftId === draftId &&
      grant.auditId === auditId && grant.version === version);
    return remaining;
  }
  async function read(url, validate) {
    const response = await interruptible(consent, Math.min(permission(), 3000), signal => get(url, { signal }));
    permission();
    ensure(validate(response));
    const { completeness, missingFields } = response.meta;
    ensure(completeness === 'complete' ? !missingFields.length :
      validate === header && missingFields.length === 1 && missingFields[0] === 'sourceCoverage.sib_local');
    return response.data;
  }
  async function snapshot() {
    const audit = await read(path, header);
    expiresAt = Math.min(expiresAt, Date.parse(audit.expiresAt));
    permission();
    ensure(audit.auditId === auditId && audit.ownerId === ownerId && audit.access === 'owner' &&
      audit.version === version && audit.summary.total <= 300);
    return audit.summary.total;
  }

  try {
    permission();
    ensure(citations.length <= 100);
    const requested = draftDois(citations);
    ensure(requested.size);
    // The completed operation is the only agreed proof until AURA supplies a verifiable receipt.
    const op = await read(api + '/operaciones/' + encodeURIComponent(operationId), job);
    ensure(op.operationId === operationId && op.kind === 'refcheck_iniciar_auditoria' &&
      op.status === 'succeeded' && op.resultRefs.some(ref => ref.kind === 'audit' && ref.resourceId === auditId));
    expiresAt = Math.min(expiresAt, Date.parse(op.expiresAt));

    const total = await snapshot();
    const entries = [];
    const cursors = new Set();
    let cursor = null;
    do {
      const query = new URLSearchParams({ limit: '50' });
      if (cursor !== null) query.set('cursor', cursor);
      const result = await read(path + '/referencias?' + query, page);
      ensure(result.items.length === Math.min(50, total - entries.length));
      entries.push(...result.items);
      cursor = result.page.nextCursor;
      ensure((cursor === null) === (entries.length === total) && !cursors.has(cursor));
      cursors.add(cursor);
    } while (cursor !== null);
    ensure(new Set(entries.map(ref => ref.referenceId)).size === total && await snapshot() === total);
    const links = project(entries, requested);
    ensure(links.length);
    const projection = { auditId, version, links };
    await interruptible(consent, permission(), signal => analyze(structuredClone(projection), { signal }));
    ensure(await snapshot() === total);
    return projection;
  } catch {
    return { decision: 'confirm_independent_review' };
  }
}
