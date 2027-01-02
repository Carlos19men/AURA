import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Jobs } from '../../src/operations/jobs.js';
import { IntakeWorker } from '../../src/refcheck/intake/worker.js';
import { CONFIRMATIONS, type LocalConfirmations } from '../../src/shared/confirmations.js';
import { fingerprint } from '../../src/shared/fingerprint.js';
import type { OperationId } from '../../src/shared/operations.js';
import { contractError, NOW, startApp, tokenFor } from '../http/harness.js';

const LIST = 'refcheck_listar_auditorias';
const DETAIL = 'refcheck_consultar_auditoria';
const REFERENCES = 'refcheck_listar_referencias';
const REFERENCE = 'refcheck_consultar_referencia';
const RESOLVE = 'refcheck_resolver_referencia';
const EXPORT = 'refcheck_exportar_bibliografia';
const POLL = 'refcheck_consultar_operacion';
const ROOT = '/api/v1/refcheck/auditorias';
const DAY = 24 * 60 * 60 * 1000;

const url = process.env.G2_TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('G2_TEST_DATABASE_URL must name a disposable database ending in _test');

const { app, clock, send, close } = await startApp({ env: { GRUPO2_MODE: 'local', DATABASE_URL: url }, doubles: false, limited: false });
const jobs: Jobs = app.get(Jobs);
const worker = app.get(IntakeWorker);
const run = `rc03-${randomUUID()}`;
let student = '';

interface Audit { auditId: string; version: number; label: string | null; summary: { byStatus: Record<string, number> } }
interface Reference { referenceId: string; position: number; version: number; status: string; candidates: { candidateId: string; record: { title: string } }[] }
interface Page<T> { items: T[]; page: { nextCursor: string | null } }

const bearer = (id: OperationId, sub: string) => {
  const iat = Math.floor(clock.now.getTime() / 1000);
  return { authorization: `Bearer ${tokenFor(id, { sub, iat, nbf: iat, exp: iat + 120 })}` };
};
const get = async (id: OperationId, path: string, sub = student) => {
  const reply = await send('GET', ROOT + path, bearer(id, sub));
  if ([200, 404, 422].includes(reply.status)) expect(contractError(id, reply.status, reply.body)).toBeNull();
  return reply;
};
const list = async (query = '', sub = student) => (await get(LIST, query, sub)).body.data as Page<Audit>;
const references = async (auditId: string, query = '') => (await get(REFERENCES, `/${auditId}/referencias${query}`)).body.data as Page<Reference>;
const cursorOf = (page: Page<unknown>) => encodeURIComponent(page.page.nextCursor ?? '');

// One reference per state that the synthetic sources can produce.
const VERIFIED = 'Vega, A. (2022). Redes del Orinoco. Datos, 4, 10-18. https://doi.org/10.9999/red';
const DOUBTFUL = 'Ríos, P. (2019). Datos en redes.';
const UNKNOWN = 'Autor, A. (2020). Obra desconocida.';

async function audit(text: string, label: string | null = null, sub = student) {
  const reply = await send('POST', ROOT, { ...bearer('refcheck_iniciar_auditoria', sub), 'idempotency-key': randomUUID() },
    { label, styleHint: 'auto', source: { kind: 'pasted_references', text } });
  expect(reply.status).toBe(202);
  await worker.tick();
  const { statusUrl } = reply.body.data as { statusUrl: string };
  const job = await send('GET', statusUrl, bearer(POLL, sub));
  expect(job.status).toBe(200);
  expect(contractError(POLL, 200, job.body)).toBeNull();
  expect(job.body.data).toMatchObject({ status: 'succeeded' });
  const { resultRefs } = job.body.data as { resultRefs: { kind: string; resourceId: string }[] };
  const id = resultRefs.find((item) => item.kind === 'audit')?.resourceId;
  if (!id) throw new Error('The audit was not published');
  return id;
}

async function resolve(auditId: string, { referenceId, version, candidates }: Reference, expectedStatus = 200) {
  const body = { expectedVersion: version, decision: { kind: 'select_candidate', candidateId: candidates[0]?.candidateId } };
  const confirmationId = randomUUID();
  app.get<LocalConfirmations>(CONFIRMATIONS).grant(confirmationId, {
    subject: student, operationId: RESOLVE, expiresAt: new Date(clock.now.getTime() + 60_000),
    inputFingerprint: fingerprint({ path: { auditId, referenceId }, query: {}, body }),
  });
  const headers = { ...bearer(RESOLVE, student), 'idempotency-key': randomUUID(), 'x-confirmation-id': confirmationId };
  const submit = async () => {
    const reply = await send('PUT', `${ROOT}/${auditId}/referencias/${referenceId}/resolucion`, headers, body);
    expect(reply.status).toBe(expectedStatus);
    expect(contractError(RESOLVE, expectedStatus, reply.body)).toBeNull();
    return reply.body.data;
  };
  return { data: await submit(), replay: submit };
}

beforeEach(() => {
  clock.now = NOW;
  student = `${run}-${randomUUID()}`;
});

afterAll(async () => {
  try {
    await jobs.transaction(async (db) => {
      await db.$executeRaw`DELETE FROM grupo2.audits WHERE starts_with(owner, ${run})`;
      await db.$executeRaw`DELETE FROM grupo2.receipts WHERE starts_with(subject, ${run})`;
      await db.$executeRaw`DELETE FROM grupo2.jobs WHERE starts_with(owner, ${run})`;
      await db.$executeRaw`DELETE FROM grupo2.outbox WHERE starts_with(recipient, ${run})`;
    });
  } finally {
    await close();
  }
});

describe('RC-03 · audit history', () => {
  it('pages the audits of the student, latest update first and also when updates share an instant', async () => {
    expect(await list()).toEqual({ items: [], page: { nextCursor: null } });
    const oldest = await audit(DOUBTFUL, 'Capítulo 1');
    clock.now = new Date(NOW.getTime() + 60_000);
    const tied = [await audit(UNKNOWN), await audit(UNKNOWN)].sort().reverse();
    await audit(UNKNOWN, 'Ajena', `${student}-other`);

    const first = await list('?limit=2');
    expect(first.items.map((item) => item.auditId)).toEqual(tied);
    const second = await list(`?limit=2&cursor=${cursorOf(first)}`);
    expect(second).toMatchObject({ items: [{ auditId: oldest, label: 'Capítulo 1' }], page: { nextCursor: null } });

    const single = await list('?limit=1');
    expect((await list(`?limit=1&cursor=${cursorOf(single)}`)).items.map((item) => item.auditId)).toEqual(tied.slice(1));

    const [reference] = (await references(oldest)).items;
    if (!reference) throw new Error('Reference missing');
    clock.now = new Date(NOW.getTime() + 120_000);
    await resolve(oldest, reference);
    expect((await list()).items.map((item) => item.auditId)).toEqual([oldest, ...tied]);
  });

  it('rejects a cursor of another student, another listing or altered by hand', async () => {
    await audit(UNKNOWN);
    await audit(UNKNOWN);
    const cursor = cursorOf(await list('?limit=1'));
    expect((await get(LIST, `?cursor=${cursor}`, `${student}-other`)).status).toBe(422);
    expect((await get(LIST, `?relation=shared_with_me&cursor=${cursor}`)).status).toBe(422);
    const [digest] = JSON.parse(Buffer.from(decodeURIComponent(cursor), 'base64url').toString()) as [string];
    for (const position of ['', 'x|y', '9999999|a', '2026-13-45T00:00:00.000Z|a', '2026-12-28T12:00:00.000Z|\0']) {
      const forged = Buffer.from(JSON.stringify([digest, position])).toString('base64url');
      expect((await get(LIST, `?cursor=${forged}`)).status, position).toBe(422);
    }
    expect((await get(LIST, '?limit=51')).status).toBe(422);
  });

  it('says that shared audits may be missing when the reader has no verified address', async () => {
    await audit(UNKNOWN);
    const reply = await get(LIST, '?relation=shared_with_me');
    expect(reply.body.data).toEqual({ items: [], page: { nextCursor: null } });
    expect(reply.body.meta).toMatchObject({ completeness: 'partial' });
  });
});

describe('RC-03 · one audit', () => {
  it('returns the stored summary and warns when the local index was not used', async () => {
    const auditId = await audit([VERIFIED, DOUBTFUL, UNKNOWN].join('\n'), 'Tesis');
    const reply = await get(DETAIL, `/${auditId}`);
    expect(reply.body.data).toMatchObject({
      auditId, ownerId: student, access: 'owner', label: 'Tesis', version: 1, sourceKind: 'pasted_references', detectedStyle: 'apa',
      createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), expiresAt: new Date(NOW.getTime() + 90 * DAY).toISOString(),
      summary: { total: 3, byStatus: { verified: 1, doubtful: 1, not_found: 1 } },
      citationCheck: { applicable: false, citationsWithoutReference: null, uncitedReferences: null }, shares: [],
    });
    const partial = { completeness: 'partial', warnings: [expect.stringContaining('catálogo local')], missingFields: ['sourceCoverage.sib_local'] };
    expect(reply.body.meta).toMatchObject(partial);
    expect((await get(LIST, '')).body.meta).toMatchObject(partial);
  });

  it('keeps manual coverage partial on headers and history, without downgrading complete reference pages', async () => {
    const auditId = await audit(VERIFIED);
    const setBasis = async (basis: 'manual_load' | 'library_sync') => {
      const local = { source: 'sib_local', state: 'used', basis, dataAsOf: clock.now.toISOString() };
      await jobs.transaction((db) => db.$executeRaw`UPDATE grupo2.audits
        SET analysis=jsonb_set(analysis,'{sourceCoverage,2}',${JSON.stringify(local)}::jsonb)
        WHERE id=${auditId}`);
    };
    const complete = { completeness: 'complete', warnings: [], missingFields: [] };
    const partial = { completeness: 'partial', warnings: [expect.stringContaining('carga manual')], missingFields: ['sourceCoverage.sib_local'] };
    await setBasis('manual_load');
    expect((await get(DETAIL, `/${auditId}`)).body.meta).toMatchObject(partial);
    expect((await get(LIST, '')).body.meta).toMatchObject(partial);
    expect((await get(REFERENCES, `/${auditId}/referencias`)).body.meta).toMatchObject(complete);

    await setBasis('library_sync');
    expect((await get(DETAIL, `/${auditId}`)).body.meta).toMatchObject(complete);
    expect((await get(LIST, '')).body.meta).toMatchObject(complete);
  });

  it('hides every read from another student and after the expiry', async () => {
    const auditId = await audit(UNKNOWN);
    const referenceId = (await references(auditId)).items[0]?.referenceId ?? '';
    const reads = [[DETAIL, `/${auditId}`], [REFERENCES, `/${auditId}/referencias`], [REFERENCE, `/${auditId}/referencias/${referenceId}`]] as const;
    for (const [id, path] of reads) {
      expect((await get(id, path)).status, id).toBe(200);
      expect((await get(id, path, `${student}-other`)).status, id).toBe(404);
    }
    expect((await get(REFERENCE, `/${await audit(UNKNOWN)}/referencias/${referenceId}`)).status).toBe(404);
    clock.now = new Date(NOW.getTime() + 90 * DAY);
    for (const [id, path] of reads) expect((await get(id, path)).status, id).toBe(404);
    expect((await list()).items).toEqual([]);
  });

  it('does not present an audit without diagnosis as a result', async () => {
    const auditId = await audit(UNKNOWN);
    await jobs.transaction(async (db) => {
      await db.$executeRaw`UPDATE grupo2.audits SET analysis=NULL WHERE id=${auditId}`;
      await db.$executeRaw`UPDATE grupo2.audit_references SET diagnosis=NULL WHERE audit_id=${auditId}`;
    });
    expect((await get(DETAIL, `/${auditId}`)).status).toBe(503);
    expect((await get(REFERENCES, `/${auditId}/referencias?status=verified`)).status).toBe(503);
    const reply = await get(LIST, '');
    expect(reply.body).toMatchObject({ data: { items: [] }, meta: { completeness: 'partial' } });
  });
});

describe('RC-03 · references', () => {
  it('pages by position, combines the filters and returns the same reference on its own', async () => {
    const auditId = await audit([DOUBTFUL, VERIFIED, UNKNOWN, VERIFIED, UNKNOWN].join('\n'));
    const positions: number[] = [];
    let query = '?limit=2';
    for (;;) {
      const page = await references(auditId, query);
      positions.push(...page.items.map((item) => item.position));
      if (!page.page.nextCursor) break;
      query = `?limit=2&cursor=${cursorOf(page)}`;
    }
    expect(positions).toEqual([1, 2, 3, 4, 5]);

    const found = async (filter: string) => (await references(auditId, filter)).items.map((item) => item.position);
    expect(await found('?status=not_found')).toEqual([3, 5]);
    expect(await found('?needsManualReview=false')).toEqual([2, 4]);
    expect(await found('?status=duplicate&needsManualReview=false')).toEqual([4]);
    expect(await found('?status=verified&needsManualReview=true')).toEqual([]);

    const [reference] = (await references(auditId, '?status=doubtful')).items;
    expect((await get(REFERENCE, `/${auditId}/referencias/${reference?.referenceId}`)).body.data).toEqual(reference);
  });

  it('rejects the second page when the audit changed, or when the filter or the audit is another', async () => {
    const auditId = await audit([DOUBTFUL, UNKNOWN, UNKNOWN].join('\n'));
    const other = await audit([UNKNOWN, UNKNOWN].join('\n'));
    const first = await references(auditId, '?limit=1');
    const next = `cursor=${cursorOf(first)}`;
    expect((await references(auditId, `?limit=1&${next}`)).items).toMatchObject([{ position: 2 }]);
    expect((await get(REFERENCES, `/${auditId}/referencias?status=not_found&${next}`)).status).toBe(422);
    expect((await get(REFERENCES, `/${other}/referencias?${next}`)).status).toBe(422);

    const [reference] = first.items;
    if (!reference) throw new Error('Reference missing');
    await resolve(auditId, reference);
    expect((await get(REFERENCES, `/${auditId}/referencias?limit=1&${next}`)).status).toBe(422);
    expect((await references(auditId, '?limit=1')).items).toMatchObject([{ position: 1, version: 2, status: 'with_discrepancies' }]);
    expect((await get(DETAIL, `/${auditId}`)).body.data).toMatchObject({ version: 2, summary: { byStatus: { doubtful: 0, with_discrepancies: 1 } } });
  });
});

describe('RC-04 · from the owner’s history to the bibliography', () => {
  it('uses the displayed candidate once and exports the same revision in both styles', async () => {
    const diaz = 'Díaz, M. (2023). Bosques del sur. doi:10.9999/bosques';
    const auditId = await audit([DOUBTFUL, 'Pérez, J. (2010). El río.', diaz, diaz].join('\n'));
    expect((await list()).items).toMatchObject([{ auditId, version: 1 }]);
    const first = await references(auditId, '?limit=3');
    const [row, , other] = first.items;
    if (!row || !other?.candidates.length || !first.page.nextCursor) throw new Error('First page missing');
    const path = `/${auditId}/referencias/${row.referenceId}`;
    const shown = (await get(REFERENCE, path)).body.data as Reference;
    const [candidate] = shown.candidates;
    if (!candidate) throw new Error('Candidate missing');
    expect(shown).toMatchObject({ version: 1, status: 'doubtful', rawText: DOUBTFUL });

    await resolve(auditId, { ...shown, candidates: other.candidates }, 422);
    const chosen = await resolve(auditId, shown);
    expect(chosen.data).toMatchObject({ version: 2, statusBasis: 'student_resolution', matchedRecord: candidate });
    expect(await chosen.replay()).toEqual(chosen.data);
    await resolve(auditId, shown, 409);
    expect((await get(REFERENCE, path)).body.data).toEqual(chosen.data);
    expect((await get(REFERENCES, `/${auditId}/referencias?limit=3&cursor=${cursorOf(first)}`)).status).toBe(422);
    const revision = { auditId, version: 2, summary: { total: 4, byStatus: { doubtful: 0, with_discrepancies: 1, duplicate: 1 } } };
    expect((await get(DETAIL, `/${auditId}`)).body.data).toMatchObject(revision);
    expect((await list()).items).toMatchObject([revision]);

    const [, written, verified, duplicate] = (await references(auditId)).items;
    if (!written || !verified || !duplicate) throw new Error('Reference missing');
    const selected = { referenceId: shown.referenceId, basis: 'official_record', formatted: expect.stringContaining(candidate.record.title) };
    const perez = { referenceId: written.referenceId, basis: 'as_written', formatted: expect.stringContaining('Pérez') };
    const official = { referenceId: verified.referenceId, basis: 'official_record', formatted: expect.stringContaining('Díaz') };
    for (const style of ['apa', 'ieee']) {
      const exportPath = `/${auditId}/bibliografia?style=${style}`;
      const reply = await get(EXPORT, exportPath);
      expect(reply.status).toBe(200);
      const output = reply.body.data as { text: string; entries: { formatted: string }[] };
      expect(output).toMatchObject({
        auditId, auditVersion: 2, style, omittedDuplicates: [duplicate.referenceId],
        entries: style === 'apa' ? [official, perez, selected] : [selected, perez, official],
      });
      expect(output.text).toBe(output.entries.map((entry) => entry.formatted).join('\n'));
      expect((await get(EXPORT, exportPath)).body.data).toEqual(output);
    }
  });
});
