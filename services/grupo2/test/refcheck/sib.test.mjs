import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { previewFile, SibProvider } from '../../dist/refcheck/catalog/sib.js';
import { samples } from './marc-fixtures.mjs';

const spec = JSON.parse(readFileSync(new URL('../../../../contracts/grupo2/refcheck.openapi.json', import.meta.url), 'utf8'));
const check = new Ajv2020({ strict: false }).compile({ ...spec.components.schemas.LocalRecordUpsert, components: spec.components });
const marc = 'application/marcxml+xml';
const ids = Object.keys(samples);
const sample = '66807';
const xml = samples[sample];
const reply = (type, body = xml, headers = {}) => new Response(body, { headers: { 'content-type': type, ...headers } });
const provider = (request, route = 'export') => new SibProvider({ route, knownIds: ids }, request);

test('RC-07 · the CLI draft is a G2 request, with no raw XML, auxiliary data or institutional claims', () => {
  const bytes = Buffer.from(xml);
  const { recordId, draft, evidence } = previewFile(bytes, sample, 'doc-66807');
  assert.equal(recordId, 'sib-66807');
  assert.ok(check(draft), JSON.stringify(check.errors));
  assert.equal(draft.expectedVersion, 0);
  assert.equal(draft.validationScope, 'project_review');
  assert.deepEqual(draft.provenance, {
    kind: 'library_export', documentId: 'doc-66807',
    note: 'https://sib.ucab.edu.ve/cgi-bin/koha/opac-detail.pl?biblionumber=66807',
  });
  assert.equal(evidence.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(evidence.source, 'file');
  assert.ok(!JSON.stringify(draft).includes('subfield'));
  assert.throws(() => previewFile(bytes, sample, ''), /SIB_DOCUMENT_ID/);
  assert.throws(() => previewFile(bytes, sample, 'x'.repeat(129)), /SIB_DOCUMENT_ID/);
  assert.throws(() => previewFile(bytes, '71393', 'doc-1'), /SIB_INVALID_RECORD/);
  assert.throws(() => previewFile(Buffer.alloc(2_000_001), sample, 'doc-1'), /SIB_SIZE/);
});

test('RC-07 · disabled by default, refuses an unknown or invalid ID before I/O', async () => {
  let calls = 0;
  const request = () => { calls++; return Promise.resolve(reply(marc)); };
  await assert.rejects(new SibProvider(undefined, request).getById(sample), /SIB_DISABLED/);
  for (const id of ['999', '../66807', '066807', '0', '-1', '1.1', '1e4', '66807?x=1', 66807]) {
    await assert.rejects(provider(request).getById(id), /SIB_UNKNOWN_ID/);
  }
  assert.equal(calls, 0);
});

test('RC-07 · an absent 999$c requires manual confirmation and blocks automatic association', async () => {
  const missing = '<record xmlns="http://www.loc.gov/MARC21/slim"><datafield tag="502"><subfield code="a">Tesis</subfield></datafield></record>';
  const local = previewFile(Buffer.from(missing), sample, 'doc-66807');
  assert.equal(local.review.sourceId, null);
  assert.ok(local.review.warnings.includes('missing_999c'));
  await assert.rejects(provider(() => reply(marc, missing)).getById(sample), /SIB_INVALID_RECORD/);
});

for (const route of ['export', 'rest']) {
  test('RC-07 · ' + route + ' uses only the chosen public endpoint and matches all file previews', async () => {
    for (const id of ids) {
      let calls = 0;
      const sib = provider((url, options) => {
        const path = route === 'rest' ? '/api/v1/public/biblios/' + id
          : '/cgi-bin/koha/opac-export.pl?op=export&bib=' + id + '&format=marcxml';
        assert.equal(url, 'https://sib.ucab.edu.ve' + path);
        assert.equal(options.method, 'GET');
        assert.equal(options.redirect, 'manual');
        assert.equal(options.credentials, 'omit');
        assert.deepEqual([...new Headers(options.headers).keys()], ['accept']);
        if (route === 'rest') assert.equal(new Headers(options.headers).get('accept'), marc);
        assert.ok(options.signal instanceof AbortSignal);
        calls++;
        return Promise.resolve(reply(route === 'rest' ? marc : 'application/xml; charset=utf-8', samples[id]));
      }, route);
      const remote = await sib.getById(id);
      const local = previewFile(Buffer.from(samples[id]), id, 'doc-' + id);
      assert.equal(calls, 1);
      assert.equal(remote.draft.provenance.documentId, null);
      assert.deepEqual(remote.draft.record, local.draft.record);
      assert.equal(remote.evidence.sha256, local.evidence.sha256);
      assert.equal(remote.evidence.status, 200);
      assert.equal(remote.evidence.source, route);
    }
  });
}

test('RC-07 · reject unexpected MIME, unsafe bodies, wrong identities and oversized streams', async () => {
  const binary = await provider(() => reply('application/octet-stream', xml, { 'content-disposition': 'attachment' })).getById(sample);
  assert.equal(binary.recordId, 'sib-66807');
  await assert.rejects(provider(() => reply('application/octet-stream')).getById(sample), /SIB_MIME/);
  await assert.rejects(provider(() => reply('application/xml'), 'rest').getById(sample), /SIB_MIME/);
  await assert.rejects(provider(() => reply('text/html')).getById(sample), /SIB_MIME/);
  await assert.rejects(provider(() => reply(marc, samples['71393'])).getById(sample), /SIB_INVALID_RECORD/);
  for (const invalid of ['<html>denied</html>', '{}', '<!DOCTYPE record><record/>']) {
    await assert.rejects(provider(() => reply(marc, invalid)).getById(sample), /SIB_INVALID_RECORD/);
  }
  await assert.rejects(provider(() => reply(marc, xml, { 'content-length': '2000001' })).getById(sample), /SIB_SIZE/);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(1_000_000));
      controller.enqueue(new Uint8Array(1_000_001));
      controller.close();
    },
  });
  await assert.rejects(provider(() => reply(marc, stream)).getById(sample), /SIB_SIZE/);
});

test('RC-07 · stop at HTTP failures and respect Retry-After without falling back', async () => {
  for (const [status, code] of [[302, 'SIB_REDIRECT'], [401, 'SIB_DENIED'], [403, 'SIB_DENIED'],
    [404, 'SIB_NOT_RETRIEVABLE'], [406, 'SIB_REPRESENTATION'], [500, 'SIB_UNAVAILABLE']]) {
    let calls = 0;
    const sib = provider(() => { calls++; return new Response(null, { status }); });
    await assert.rejects(sib.getById(sample), { message: code, status });
    assert.equal(calls, 1);
  }
  let calls = 0;
  const limited = provider(() => { calls++; return new Response(null, { status: 429, headers: { 'Retry-After': '60' } }); });
  await assert.rejects(limited.getById(sample), { message: 'SIB_RATE_LIMITED', retryAfterSeconds: 60 });
  await assert.rejects(limited.getById('71393'), /SIB_RATE_LIMITED/);
  assert.equal(calls, 1);
  for (const name of ['TimeoutError', 'TypeError']) {
    const down = provider(() => { throw Object.assign(new Error('do not expose details'), { name }); });
    await assert.rejects(down.getById(sample), { message: 'SIB_UNAVAILABLE' });
  }
});
