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
  return id && /^10\.\d{4,9}\/[^\s"<>]+$/.test(id) ? id : null;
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
  function permission() {
    ensure(!grant.signal.aborted && grant.expiresAt > now() && grant.scope === 'refcheck:read' &&
      grant.purpose === 'veritas' && grant.ownerId === ownerId && grant.draftId === draftId &&
      grant.auditId === auditId && grant.version === version);
  }
  async function read(url, validate) {
    permission();
    const signal = AbortSignal.any([grant.signal, AbortSignal.timeout(3000)]);
    const response = await get(url, { signal });
    signal.throwIfAborted();
    permission();
    ensure(validate(response));
    const { completeness, missingFields } = response.meta;
    ensure(completeness === 'complete' ? !missingFields.length :
      validate === header && missingFields.length === 1 && missingFields[0] === 'sourceCoverage.sib_local');
    return response.data;
  }
  async function snapshot() {
    const audit = await read(path, header);
    ensure(audit.auditId === auditId && audit.ownerId === ownerId && audit.access === 'owner' &&
      audit.version === version && Date.parse(audit.expiresAt) > now() && audit.summary.total <= 300);
    return audit.summary.total;
  }

  try {
    permission();
    ensure(citations.length <= 100);
    const requested = new Set(citations.map(doi).filter(Boolean));
    ensure(requested.size);
    const { operationId } = grant;
    // Only a trusted platform callback may attest completion beyond the job's lifetime.
    if (await platform.hasVerifiedReceipt?.({ ownerId, draftId, operationId, auditId, version }) !== true) {
      const op = await read(api + '/operaciones/' + encodeURIComponent(operationId), job);
      ensure(op.operationId === operationId && op.kind === 'refcheck_iniciar_auditoria' &&
        op.status === 'succeeded' && Date.parse(op.expiresAt) > now() &&
        op.resultRefs.some(ref => ref.kind === 'audit' && ref.resourceId === auditId));
    }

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
    await analyze(structuredClone(projection), { signal: grant.signal });
    ensure(await snapshot() === total);
    return projection;
  } catch {
    return { decision: 'confirm_independent_review' };
  }
}
