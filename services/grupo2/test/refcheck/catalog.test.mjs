import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LocalAnalyzer } from '../../dist/refcheck/analysis/analysis.js';
import { previewFile } from '../../dist/refcheck/catalog/sib.js';
import { prepare, filters, pagination } from '../../dist/refcheck/catalog/records.js';
import { LocalIndex } from '../../dist/refcheck/catalog/index.js';
import { ProblemException } from '../../dist/shared/problem.js';
import { samples } from './marc-fixtures.mjs';

const now = () => new Date('2026-12-29T10:00:00Z');
const { recordId, draft } = previewFile(Buffer.from(samples['66807']), '66807', 'doc-66807');
const invalid = /INVALID_OR_INSUFFICIENT_INPUT/;

test('RC-07 binds the SIB identity, source note and document to a reviewed draft', () => {
  const evidence = prepare(recordId, draft);
  assert.equal(evidence.remote, '66807');
  assert.equal(evidence.url, draft.provenance.note);
  assert.equal(evidence.digest.length, 64);
  assert.notEqual(evidence.digest, prepare(recordId, { ...draft, callNumber: 'Cambio' }).digest);
  for (const note of [null, ' ', 'otra fuente', draft.provenance.note + '&other=1']) {
    assert.throws(() => prepare(recordId, { ...draft, provenance: { ...draft.provenance, note } }), invalid);
  }
  assert.throws(() => prepare('otra-ficha', draft), invalid);
  assert.throws(() => prepare(recordId, { ...draft, provenance: { ...draft.provenance, documentId: null } }), invalid);
  assert.throws(() => prepare(recordId, { ...draft, validationScope: 'institutional_document' }), invalid);
});

test('RC-07 cursor cannot move to another query, version or page size', () => {
  const filter = filters({ q: '  RÍOS  ' });
  assert.equal(filter.q, 'rios');
  assert.equal(filter.limit, 20);
  const page = pagination('test', filter, '2');
  const cursor = page.encode(20);
  assert.equal(pagination('test', filter, '2', cursor).offset, 20);
  assert.throws(() => pagination('test', filter, '3', cursor), invalid);
  assert.throws(() => pagination('test', { ...filter, limit: 30 }, '2', cursor), invalid);
  assert.throws(() => pagination('test', { ...filter, q: 'mapas' }, '2', cursor), invalid);
  assert.throws(() => pagination('test', filter, '2', cursor + 'x'), invalid);
  assert.throws(() => filters({ q: '   ' }), invalid);
});

const entries = [{ id: 'r1', position: 1, rawText: 'León, L. (2017). Catálogo de suelos.' }];
test('RC-07 no database or database outage does not use the synthetic SIB', async () => {
  const jobs = { transaction: async () => { throw new ProblemException('DEPENDENCY_UNAVAILABLE'); } };
  for (const databaseUrl of [undefined, 'postgresql://offline']) {
    const index = new LocalIndex(jobs, { databaseUrl }, now);
    const expected = databaseUrl ? 'unavailable' : 'not_configured';
    const result = await index.search({ q: 'suelos' });
    assert.deepEqual(result.items, []);
    assert.equal(result.index.state, expected);
    const analysis = await new LocalAnalyzer(now, undefined, records => index.snapshot(records)).analyze(entries, 'auto', async () => {});
    assert.equal(analysis.results[0].matchedRecord, null);
    assert.equal(analysis.results[0].checkedSources[2].outcome, expected);
    assert.equal(analysis.sourceCoverage[2].state, expected);
  }
});

test('RC-07 candidate ID stays bounded and retains the source identifier and public URL', async () => {
  const id = 'a'.repeat(128);
  const url = draft.provenance.note;
  const record = { ...draft.record, title: 'Catálogo de suelos', authors: ['León, L.'], year: 2017 };
  let reads = 0;
  const snapshot = async () => {
    reads++;
    return { search: { find: () => [{ id, record, url }] }, dataAsOf: now().toISOString(), missing: null };
  };
  const analyzer = new LocalAnalyzer(now, undefined, snapshot);
  const analysis = await analyzer.analyze([...entries, { ...entries[0], id: 'r2', position: 2 }], 'auto', async () => {});
  assert.equal(reads, 1);
  const hit = analysis.results[0].matchedRecord;
  assert.ok(hit.candidateId.length <= 128);
  assert.equal(hit.sourceRecordId, id);
  assert.equal(hit.url, url);
  assert.equal(analysis.results[1].duplicateOf, 'r1');
});
