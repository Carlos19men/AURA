import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { simulateReuse } from './simulator.mjs';

const api = '/api/v1/refcheck';
const spec = JSON.parse(readFileSync(new URL('../../../../../contracts/grupo2/refcheck.openapi.json', import.meta.url), 'utf8'));
const example = path => structuredClone(spec.paths[api + path].get.responses[200].content['application/json'].example);
const denied = { decision: 'confirm_independent_review' };
const clock = Date.parse('2026-12-12T14:00:00Z');

function scenario() {
  const audit = example('/auditorias/{auditId}');
  const template = example('/auditorias/{auditId}/referencias');
  const [discrepant] = template.data.items;
  const items = Array.from({ length: 51 }, (_, i) => {
    const entry = structuredClone(discrepant);
    entry.position = i + 1;
    entry.referenceId = 'ref-' + entry.position;
    if (i === 50) return entry;
    entry.status = 'verified';
    entry.discrepancies = [];
    entry.parsed.doi = '10.0000/' + (i === 0 ? 'unique' : i);
    entry.matchedRecord.record = structuredClone(entry.parsed);
    entry.matchedRecord.sourceRecordId = entry.parsed.doi;
    entry.candidates = [structuredClone(entry.matchedRecord)];
    return entry;
  });
  const byStatus = audit.data.summary.byStatus;
  for (const status of Object.keys(byStatus)) byStatus[status] = 0;
  Object.assign(byStatus, { verified: 50, with_discrepancies: 1 });
  audit.data.summary = { total: 51, byStatus, needsManualReview: 0 };
  const pages = [items.slice(0, 50), items.slice(50)].map((part, i) => ({
    data: { items: part, page: { nextCursor: i === 0 ? 'opaque+/=' : null } }, meta: structuredClone(template.meta),
  }));
  return { audit, pages };
}

function adapter({ audit, pages }) {
  const op = example('/operaciones/{operationId}');
  const { ownerId, auditId, version } = audit.data;
  const path = api + '/auditorias/' + auditId;
  Object.assign(op.data, { status: 'succeeded', progress: null,
    resultRefs: [{ kind: 'audit', resourceId: auditId, url: path }] });
  const request = { ownerId, draftId: 'draft-01', auditId, version,
    citations: [' https://doi.org/10.0000/UNIQUE ', '10.0000/example.0001', '10.0000/repeated'] };
  const consent = new AbortController();
  const grant = { ownerId, draftId: request.draftId, auditId, version, operationId: op.data.operationId,
    scope: 'refcheck:read', purpose: 'veritas', expiresAt: clock + 60_000, signal: consent.signal };
  const reads = [];
  const received = [];
  const routes = new Map([
    [api + '/operaciones/' + op.data.operationId, op], [path, audit],
    [path + '/referencias?limit=50', pages[0]],
    [path + '/referencias?limit=50&cursor=' + encodeURIComponent(pages[0].data.page.nextCursor), pages[1]],
  ]);
  const platform = {
    grant, now: () => clock,
    get(url, { signal }) {
      signal.throwIfAborted();
      reads.push(url);
      return structuredClone(routes.get(url));
    },
    analyze(value) { received.push(value); },
  };
  return { grant, request, audit, op, pages, platform, consent, reads, received,
    run: () => simulateReuse(request, platform) };
}

// Also run against API-06 when the shared scenarios are present.
const shared = new URL('../../contracts/fixtures.mjs', import.meta.url);
const sources = [scenario];
if (existsSync(shared)) sources.push((await import(shared.href)).a03);

test('A-03 · limit the whole read even if the transport ignores cancellation', { timeout: 6000 }, async () => {
  const s = adapter(scenario());
  let signal;
  s.platform.get = (_, init) => {
    signal = init.signal;
    return new Promise(() => {});
  };
  assert.deepEqual(await s.run(), denied);
  assert.ok(signal.aborted);
  assert.deepEqual(s.received, []);
});

test('A-03 · revocation interrupts an unresponsive read', { timeout: 1500 }, async () => {
  const s = adapter(scenario());
  s.platform.get = () => {
    s.consent.abort();
    return new Promise(() => {});
  };
  assert.deepEqual(await s.run(), denied);
  assert.deepEqual(s.received, []);
});

test('A-03 · revocation interrupts analysis even if the consumer keeps waiting', { timeout: 1500 }, async () => {
  const s = adapter(scenario());
  s.platform.analyze = () => {
    s.consent.abort();
    return new Promise(() => {});
  };
  assert.deepEqual(await s.run(), denied);
  assert.equal(s.reads.length, 5);
});

for (const deadline of ['consent', 'audit', 'operation']) {
  test('A-03 · stop at ' + deadline + ' expiry during pagination, analysis or delivery', async () => {
    for (const stage of ['page', 'analysis', 'delivery']) {
      const s = adapter(scenario());
      const expiry = clock + 5000;
      if (deadline === 'consent') s.grant.expiresAt = expiry;
      else (deadline === 'audit' ? s.audit : s.op).data.expiresAt = new Date(expiry).toISOString();
      s.platform.now = () => {
        const elapsed = stage === 'analysis' ? s.received.length > 0 : s.reads.length >= (stage === 'page' ? 3 : 6);
        return elapsed ? expiry : clock;
      };
      assert.deepEqual(await s.run(), denied);
      assert.equal(s.reads.length, { page: 3, analysis: 5, delivery: 6 }[stage]);
      assert.equal(s.received.length, stage === 'page' ? 0 : 1);
    }
  });
}

test('A-03 · neither a replacement grant nor a longer grant extends an active review', async () => {
  for (const change of [
    s => { s.platform.grant = { ...s.grant, operationId: 'other' }; },
    s => { s.grant.operationId = 'other'; },
    s => { s.grant.expiresAt += 60_000; },
  ]) {
    const s = adapter(scenario());
    let time = clock;
    s.platform.now = () => time;
    s.platform.analyze = () => {
      change(s);
      if (s.grant.expiresAt > clock + 60_000) time += 60_000;
    };
    assert.deepEqual(await s.run(), denied);
  }
});

for (const source of sources) {
  describe('A-03 · ' + source.name, () => {
    const setup = () => adapter(source());

    test('A-03 · 51 references, one unique DOI, no draft or probability in projection', async () => {
      const { run, received, reads, pages } = setup();
      const ref = pages[0].data.items[0];
      const output = await run();
      assert.deepEqual(output, { auditId: 'audit-example-01', version: 1, links: [{
        referenceId: 'ref-1', version: ref.version, doi: '10.0000/unique',
        source: 'crossref', retrievedAt: ref.matchedRecord.retrievedAt,
      }] });
      assert.deepEqual(received, [output]);
      assert.equal(reads.length, 6);
      assert.equal(reads[1], reads[4]);
      assert.equal(reads[1], reads[5]);
    });

    test('A-03 · rejects unrelated, revoked, expired or over-limit requests before I/O', async () => {
      for (const change of [
        s => s.consent.abort(), s => { s.grant.draftId = 'elsewhere'; }, s => { s.grant.ownerId = 'other'; },
        s => { s.grant.scope = 'boomerang:read'; }, s => { s.grant.purpose = 'tutoring'; },
        s => { s.grant.expiresAt = clock; }, s => { s.request.citations = Array(101).fill('10.0000/unique'); },
      ]) {
        const s = setup();
        change(s);
        assert.deepEqual(await s.run(), denied);
        assert.equal(s.reads.length, 0);
      }
    });

    test('A-03 · accept a DOI in a full citation, reject ambiguous and repeated draft identifiers', async () => {
      const s = setup();
      s.request.citations = ['Vega (2020). Redes. https://doi.org/10.0000/UNIQUE.', 'Texto sin DOI'];
      const result = await s.run();
      assert.deepEqual(result.links.map(l => l.doi), ['10.0000/unique']);
      for (const citations of [
        ['10.0000/unique', 'doi:10.0000/UNIQUE'],
        ['10.0000/unique', 'Vega 10.0000/unique y 10.0000/other'],
        ['Vega 10.0000/unique y 10.0000/other'],
        ['10.0000/unique', '10.0000/unique.'],
      ]) {
        const blocked = setup();
        blocked.request.citations = citations;
        assert.deepEqual(await blocked.run(), denied);
        assert.deepEqual(blocked.received, []);
      }
    });

    test('A-03 · incomplete results, duplicate DOI or IDs, pending review and stale versions fail closed', async () => {
      for (const change of [
        s => { s.op.data.status = 'processing'; }, s => { s.op.data.resultRefs[0].resourceId = 'other'; },
        s => { s.audit.data.access = 'shared_read'; }, s => { s.audit.data.summary.total = 301; },
        s => { s.audit.meta.missingFields = ['summary']; }, s => { s.pages[1].meta.completeness = 'partial'; },
        s => { s.pages[0].data.items.pop(); }, s => { s.pages[1].data.page.nextCursor = 'opaque+/='; },
        s => { s.pages[1].data.items[0].referenceId = 'ref-1'; }, s => { s.audit.data.summary.total = 52; },
        s => { s.pages[0].data.items[0].needsManualReview = true; },
        s => { s.pages[0].data.items[1].parsed.doi = 'doi:10.0000/UNIQUE'; },
        s => { s.pages[0].data.items[1].duplicateOf = 'ref-1'; },
        s => { s.pages[0].data.items[0].parsed.doi = '10.0000/other'; },
        s => { s.platform.get = () => { throw new Error('timeout'); }; },
        s => {
          const read = s.platform.get;
          s.platform.get = (...args) => {
            if (args[0].includes('cursor=')) s.audit.data.version++;
            return read(...args);
          };
        },
      ]) {
        const s = setup();
        change(s);
        assert.deepEqual(await s.run(), denied);
        assert.equal(s.received.length, 0);
      }
    });

    test('A-03 · discard at delivery on revocation, audit expiry or version change', async () => {
      for (const change of [s => s.consent.abort(), s => { s.audit.data.version++; },
        s => { s.audit.data.expiresAt = new Date(clock).toISOString(); }]) {
        const s = setup();
        s.platform.analyze = () => change(s);
        assert.deepEqual(await s.run(), denied);
      }
    });

    test('A-03 · day eight cannot use an expired operation even with a boolean attestation', async () => {
      const s = setup();
      const later = Date.parse(s.op.data.expiresAt) + 86_400_000;
      s.platform.now = () => later;
      s.grant.expiresAt = later + 60_000;
      assert.deepEqual(await s.run(), denied);
      s.platform.hasVerifiedReceipt = () => true;
      assert.deepEqual(await s.run(), denied);
      assert.deepEqual(s.received, []);
      assert.ok(s.reads.every(path => path.includes('/operaciones/')));
    });
  });
}
