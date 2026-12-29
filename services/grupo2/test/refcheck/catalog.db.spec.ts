import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { Jobs } from '../../src/operations/jobs.js';
import { previewFile } from '../../src/refcheck/catalog/sib.js';
import { REFERENCE_ANALYZER, type ReferenceAnalyzer } from '../../src/refcheck/intake/analyzer.js';
import { IntakeWorker } from '../../src/refcheck/intake/worker.js';
import { CONFIRMATIONS, type LocalConfirmations } from '../../src/shared/confirmations.js';
import { fingerprint } from '../../src/shared/fingerprint.js';
import { contractError, startApp, tokenFor } from '../http/harness.js';
import { samples } from './marc-fixtures.mjs';

const url = process.env.G2_TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Use a disposable database ending in _test');
const { app, close, send, clock } = await startApp({ env: { GRUPO2_MODE: 'local', DATABASE_URL: url }, doubles: false, limited: false });
const admin = 'rc07-' + randomUUID();
const student = admin + '-student';
const root = '/api/v1/refcheck/';
const base = root + 'catalogo-local';
const WRITE = 'refcheck_mantener_registro_local';
const FIND = 'refcheck_consultar_catalogo_local';
const SOURCES = 'refcheck_consultar_fuentes';
const grants = app.get<LocalConfirmations>(CONFIRMATIONS);
const jobs: Jobs = app.get(Jobs);
const analyzer: ReferenceAnalyzer = app.get<ReferenceAnalyzer>(REFERENCE_ANALYZER);
const draft = {
  expectedVersion: 0, kind: 'thesis', state: 'active', validationScope: 'project_review', callNumber: null,
  record: { authors: ['Ríos, P.'], title: 'Botánica del Caroní', year: 2021, doi: null, isbn: null,
    container: null, pages: null, volume: null },
  provenance: { kind: 'manual_entry', note: 'Ficha de prueba', documentId: null },
};

function headers(recordId: string, body: unknown) {
  const id = randomUUID();
  grants.grant(id, { subject: admin, operationId: WRITE, expiresAt: new Date(+clock.now + 60_000),
    inputFingerprint: fingerprint({ path: { recordId }, query: {}, body }) });
  return { 'idempotency-key': randomUUID(), 'x-confirmation-id': id,
    authorization: 'Bearer ' + tokenFor(WRITE, { sub: admin }) };
}

const put = (id: string, body: unknown, auth = headers(id, body)) => send('PUT', base + '/' + id, auth, body);
const get = (query: string) => send('GET', base + '?' + query, { authorization: 'Bearer ' + tokenFor(FIND, { role: 'USER' }) });
const analyze = () => analyzer.analyze([{ id: 'a', position: 1, rawText: 'Ríos, P. (2021). Botánica del Caroní.' }],
  'auto', async () => {});

afterAll(async () => {
  try {
    await jobs.transaction(async db => {
      await db.$executeRaw`DELETE FROM grupo2.local_records WHERE reviewer=${admin}`;
      await db.$executeRaw`DELETE FROM grupo2.receipts WHERE subject IN (${admin}, ${student})`;
      await db.$executeRaw`DELETE FROM grupo2.outbox WHERE recipient=${student}`;
      await db.$executeRaw`DELETE FROM grupo2.audits WHERE owner=${student}`;
      await db.$executeRaw`DELETE FROM grupo2.jobs WHERE owner=${student}`;
    });
  } finally {
    await close();
  }
});

it('RC-07 protects publication, versions and cursor consistency, and preserves past matches', async () => {
  const a = admin + '-a', b = admin + '-b';
  const auth = headers(a, draft);
  expect((await put(a, draft, { ...auth, authorization: 'Bearer ' + tokenFor(WRITE, { role: 'USER', sub: admin }) })).status).toBe(403);
  expect((await put(a, { ...draft, validationScope: 'institutional_document' })).status).toBe(422);
  const saved = await put(a, draft, auth);
  expect(saved.status).toBe(200);
  expect(contractError(WRITE, 200, saved.body)).toBeNull();
  expect((await put(a, draft, auth)).body.data).toEqual(saved.body.data);
  expect((await put(a, draft)).status).toBe(409);
  expect((await put(b, { ...draft, record: { ...draft.record, title: 'Botánica del Arauca' } })).status).toBe(200);
  const sources = await send('GET', root + 'fuentes', { authorization: 'Bearer ' + tokenFor(SOURCES) });
  expect(contractError(SOURCES, 200, sources.body)).toBeNull();
  expect(sources.body.meta?.completeness).toBe('partial');
  const q = 'q=botanica&kind=thesis&year=2021&limit=1';
  const first = await get(q);
  expect(contractError(FIND, 200, first.body)).toBeNull();
  expect(first.body.data).toMatchObject({ items: [{ recordId: a }], index: { state: 'available', basis: 'manual_load' } });
  const { page } = first.body.data as { page: { nextCursor: string } };
  const cursor = '&cursor=' + page.nextCursor;
  expect((await get(q + cursor)).body.data).toMatchObject({ items: [{ recordId: b }], page: { nextCursor: null } });
  expect((await get('q=rios' + cursor)).status).toBe(422);
  const before = await analyze();
  const retire = { ...draft, expectedVersion: 1, state: 'retired' };
  const race = await Promise.all([put(a, retire), put(a, retire)]);
  expect(race.map(r => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
  expect((await get(q + cursor)).status).toBe(422);
  expect((await get('q=rios')).body.data).toMatchObject({ items: [{ recordId: b }] });
  expect((await analyze()).results[0]?.matchedRecord).toBeNull();
  expect(before.results[0]?.matchedRecord?.sourceRecordId).toBe(a);
});

it('RC-07 imports five reviewed MARCXML records and keeps the published RC-03 evidence after a correction', async () => {
  const files = Object.entries(samples);
  const previews = files.map(([id, xml]) => previewFile(Buffer.from(xml), id, admin + '-' + id));
  expect(previews).toHaveLength(5);
  for (const { recordId, draft: entry } of previews) {
    const saved = await put(recordId, entry);
    expect(saved.status, recordId).toBe(200);
    expect(contractError(WRITE, 200, saved.body)).toBeNull();
    expect(saved.body.data).toMatchObject({ recordId, version: 1, provenance: entry.provenance, validationScope: 'project_review' });
    const query = new URLSearchParams({ q: entry.record.authors.join(' '), kind: 'thesis', year: String(entry.record.year) });
    const found = await get(query.toString());
    expect(contractError(FIND, 200, found.body)).toBeNull();
    expect(found.body.meta?.completeness).toBe('partial');
    expect(found.body.data).toMatchObject({ items: [saved.body.data], index: { basis: 'manual_load' } });
  }

  const text = previews.map(({ draft: { record } }) =>
    `${record.authors.join('; ')} (${record.year}). ${record.title}.`).join('\n');
  const owner = { role: 'USER', sub: student };
  const started = await send('POST', root + 'auditorias', {
    authorization: 'Bearer ' + tokenFor('refcheck_iniciar_auditoria', owner), 'idempotency-key': randomUUID(),
  }, { label: null, styleHint: 'auto', source: { kind: 'pasted_references', text } });
  expect(started.status).toBe(202);
  await app.get(IntakeWorker).tick();
  const { statusUrl } = started.body.data as { statusUrl: string };
  const job = await send('GET', statusUrl, { authorization: 'Bearer ' + tokenFor('refcheck_consultar_operacion', owner) });
  expect(job.body.data).toMatchObject({ status: 'succeeded', resultRefs: [{ kind: 'audit' }] });
  const { resultRefs } = job.body.data as { resultRefs: [{ url: string }] };
  const read = async () => {
    const reply = await send('GET', resultRefs[0].url + '/referencias', {
      authorization: 'Bearer ' + tokenFor('refcheck_listar_referencias', owner),
    });
    expect(contractError('refcheck_listar_referencias', 200, reply.body)).toBeNull();
    return reply.body.data;
  };
  const before = await read();
  expect(before).toMatchObject({ items: previews.map(({ recordId, draft: entry }) => ({
    status: 'verified', matchedRecord: { source: 'sib_local', sourceRecordId: recordId, record: entry.record },
  })) });

  // A second import prepared before the review cannot silently undo that review.
  const [id, xml] = files[0]!;
  const { recordId, draft: original } = previews[0]!;
  const next = previewFile(Buffer.from(xml), id, admin + '-revision').draft;
  const correction = { ...original, expectedVersion: 1, record: { ...original.record, title: 'Título revisado' } };
  expect((await put(recordId, correction)).body.data).toMatchObject({ version: 2 });
  const stale = await put(recordId, { ...next, expectedVersion: 1 });
  expect(stale.status).toBe(409);
  expect(contractError(WRITE, 409, stale.body)).toBeNull();
  expect((await get('q=titulo+revisado')).body.data).toMatchObject({ items: [{ recordId, version: 2 }] });

  const reviewed = { ...next, expectedVersion: 2, record: correction.record };
  const saved = await put(recordId, reviewed);
  expect(saved.body.data).toMatchObject({ recordId, version: 3, record: correction.record, provenance: next.provenance });
  const author = encodeURIComponent(original.record.authors.join(' '));
  expect((await get('q=' + author)).body.data).toMatchObject({ items: [saved.body.data] });
  expect((await put(recordId, { ...reviewed, expectedVersion: 3, state: 'retired' })).body.data).toMatchObject({ version: 4 });
  expect((await get('q=' + author)).body.data).toMatchObject({ items: [] });
  expect(await read()).toEqual(before);
});
