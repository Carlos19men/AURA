import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { Jobs } from '../../src/operations/jobs.js';
import { REFERENCE_ANALYZER, type ReferenceAnalyzer } from '../../src/refcheck/intake/analyzer.js';
import { CONFIRMATIONS, type LocalConfirmations } from '../../src/shared/confirmations.js';
import { fingerprint } from '../../src/shared/fingerprint.js';
import { contractError, startApp, tokenFor } from '../http/harness.js';

const url = process.env.G2_TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Use a disposable database ending in _test');
const { app, close, send, clock } = await startApp({ env: { GRUPO2_MODE: 'local', DATABASE_URL: url }, doubles: false, limited: false });
const admin = 'rc07-' + randomUUID();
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
      await db.$executeRaw`DELETE FROM grupo2.receipts WHERE subject=${admin}`;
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
