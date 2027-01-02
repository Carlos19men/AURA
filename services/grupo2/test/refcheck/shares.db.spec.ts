import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { VERIFIED_EMAILS } from '../../src/refcheck/shares/access.js';
import type { Share } from '../../src/refcheck/shares/share.js';
import type { OperationId } from '../../src/shared/operations.js';
import { ProblemException } from '../../src/shared/problem.js';
import { NOW } from '../http/harness.js';
import { DAY, DELETE_ONE, DOUBTFUL, REVOKE, startSharing } from './sharing-fixture.js';

const { clock, jobs, emails, person, get, write, audit, share, close } = await startSharing('rc08');
const LIST = 'refcheck_listar_auditorias';
const DETAIL = 'refcheck_consultar_auditoria';
let address = '';
let student = '';
let tutor = '';

interface AuditView { auditId: string; ownerId: string; access: string; version: number; expiresAt: string; shares: Share[] }
interface Listing { items: AuditView[]; page: { nextCursor: string | null } }

const detail = async (auditId: string, sub: string) => (await get(DETAIL, `/${auditId}`, sub)).body.data as AuditView;
const listed = async (sub: string, query = '?relation=shared_with_me') => (await get(LIST, query, sub)).body.data as Listing;
const revoke = (sub: string, auditId: string, shareId: string, key?: string) => write(REVOKE, sub, { auditId, shareId }, key ? { key } : {});

async function readsOf(auditId: string): Promise<[OperationId, string][]> {
  const { items } = (await get('refcheck_listar_referencias', `/${auditId}/referencias`, student)).body.data as { items: { referenceId: string }[] };
  return [
    [DETAIL, `/${auditId}`],
    ['refcheck_listar_referencias', `/${auditId}/referencias`],
    ['refcheck_consultar_referencia', `/${auditId}/referencias/${items[0]?.referenceId}`],
    ['refcheck_consultar_cruce_citas', `/${auditId}/citas`],
    ['refcheck_exportar_bibliografia', `/${auditId}/bibliografia?style=apa`],
  ];
}
const statuses = (reads: [OperationId, string][], sub: string) => Promise.all(reads.map(async ([id, path]) => (await get(id, path, sub)).status));
const all = (status: number) => Array.from({ length: 5 }, () => status);

beforeEach(() => {
  vi.restoreAllMocks();
  clock.now = NOW;
  student = person();
  // One address per test: what other tests shared must not show up in the listings.
  address = `tutor.${randomUUID()}@ucab.edu.ve`;
  tutor = person(address);
});
afterAll(close);

describe('RC-08 · reading a shared audit', () => {
  it('opens the five reads to the verified recipient only, and closes them on the next read after a revocation', async () => {
    const auditId = await audit(student);
    const reads = await readsOf(auditId);
    const stranger = person('otra.persona@ucab.edu.ve');
    const unverified = person();
    expect(await statuses(reads, tutor)).toEqual(all(404));

    // The address is compared without case, and the link is the one of the report.
    const { status, data } = await share(student, auditId, address.replace('tutor', 'Tutor'));
    expect(status).toBe(201);
    expect(data).toMatchObject({ auditId, recipientEmail: address, access: 'read_only', state: 'active',
      createdAt: NOW.toISOString(), expiresAt: new Date(+NOW + 30 * DAY).toISOString(), url: `/api/v1/refcheck/auditorias/${auditId}` });
    expect(await statuses(reads, tutor)).toEqual(all(200));
    expect(await statuses(reads, student)).toEqual(all(200));
    for (const sub of [stranger, unverified]) expect(await statuses(reads, sub)).toEqual(all(404));

    expect(await revoke(student, auditId, data.shareId)).toMatchObject({ status: 200, data: { shareId: data.shareId, state: 'revoked' } });
    expect(await statuses(reads, tutor)).toEqual(all(404));
    expect((await listed(tutor)).items).toEqual([]);
    expect(await statuses(reads, student)).toEqual(all(200));
  });

  it('hides the other recipients from the tutor and shows all of them to the owner', async () => {
    const auditId = await audit(student);
    await share(student, auditId, address);
    clock.now = new Date(+NOW + 1000);
    await share(student, auditId, 'segundo@est.ucab.edu.ve');
    const own = await detail(auditId, student);
    expect(own).toMatchObject({ access: 'owner', shares: [{ recipientEmail: address }, { recipientEmail: 'segundo@est.ucab.edu.ve' }] });
    expect((await listed(student, '')).items[0]?.shares).toHaveLength(2);
    expect(await detail(auditId, tutor)).toMatchObject({ access: 'shared_read', ownerId: student, shares: [] });
    const reply = await get(LIST, '?relation=shared_with_me', tutor);
    expect(reply.body.data).toMatchObject({ items: [{ auditId, access: 'shared_read', ownerId: student, shares: [] }] });
    expect(JSON.stringify(reply.body)).not.toContain('segundo@');
    expect((await listed(tutor, '')).items).toEqual([]);
    expect((await listed(student)).items).toEqual([]);
  });

  it('pages what several students shared, and keeps the cursor of each relation apart', async () => {
    const other = person();
    const first = await audit(student);
    clock.now = new Date(+NOW + 1000);
    const second = await audit(other);
    await share(student, first, address);
    await share(other, second, address);
    const page = await listed(tutor, '?relation=shared_with_me&limit=1');
    expect(page.items.map(a => a.auditId)).toEqual([second]);
    const cursor = encodeURIComponent(page.page.nextCursor ?? '');
    expect(await listed(tutor, `?relation=shared_with_me&limit=1&cursor=${cursor}`)).toMatchObject({ items: [{ auditId: first }], page: { nextCursor: null } });
    expect((await get(LIST, `?cursor=${cursor}`, tutor)).status).toBe(422);
  });

  it('shows the later corrections of the student and refuses every change by the tutor', async () => {
    const auditId = await audit(student);
    const { data } = await share(student, auditId, address);
    const reference = ((await get('refcheck_listar_referencias', `/${auditId}/referencias`, tutor)).body.data as
      { items: { referenceId: string; candidates: { candidateId: string }[] }[] }).items[0];
    if (!reference) throw new Error('Reference missing');
    const path = { auditId, referenceId: reference.referenceId };
    const body = { expectedVersion: 1, decision: { kind: 'select_candidate', candidateId: reference.candidates[0]?.candidateId } };
    expect((await write('refcheck_resolver_referencia', tutor, path, { body })).status).toBe(404);
    expect((await share(tutor, auditId, 'tercero@ucab.edu.ve')).status).toBe(404);
    expect((await revoke(tutor, auditId, data.shareId)).status).toBe(404);
    expect((await write(DELETE_ONE, tutor, { auditId }, { query: { expectedVersion: 1 } })).status).toBe(404);
    expect((await write('refcheck_resolver_referencia', student, path, { body })).status).toBe(200);
    expect(await detail(auditId, tutor)).toMatchObject({ version: 2, access: 'shared_read' });
  });

  it('keeps the audits of a student readable while the address service is down', async () => {
    const auditId = await audit(student);
    const reads = await readsOf(auditId);
    await share(student, auditId, address);
    for (const failure of [new ProblemException('DEPENDENCY_UNAVAILABLE'), new Error('PRIVATE')]) {
      vi.spyOn(emails, 'of').mockRejectedValue(failure);
      expect(await statuses(reads, student)).toEqual(all(200));
      expect((await get('refcheck_consultar_referencia', `/${auditId}/referencias/${randomUUID()}`, student)).status).toBe(404);
      expect(await statuses(reads, tutor)).toEqual(all(503));
    }
  });

  it('closes every read when the share ends while the address is being verified', async () => {
    const auditId = await audit(student);
    await share(student, auditId, address, { expiresInDays: 1 });
    const reads = await readsOf(auditId);
    const verify = emails.of.bind(emails);
    // The owner corrects the report once the share is over.
    vi.spyOn(emails, 'of').mockImplementation(async subject => {
      clock.now = new Date(+NOW + DAY);
      await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.audits SET version=2, updated=${clock.now} WHERE id=${auditId}`);
      return verify(subject);
    });
    for (const [id, path] of reads) {
      clock.now = new Date(+NOW + DAY - 1);
      expect([id, (await get(id, path, tutor)).status]).toEqual([id, 404]);
    }
    clock.now = new Date(+NOW + DAY - 1);
    expect((await listed(tutor)).items).toEqual([]);
  });

  it('does not wait for an address service that hangs', async () => {
    const auditId = await audit(student);
    vi.spyOn(emails, 'of').mockReturnValue(new Promise(() => undefined));
    expect((await get(DETAIL, `/${auditId}`, tutor)).status).toBe(503);
  });
});

describe('RC-08 · granting', () => {
  it('ends by the clock, and never after the audit', async () => {
    const auditId = await audit(student);
    await share(student, auditId, address, { expiresInDays: 1 });
    clock.now = new Date(+NOW + DAY - 1);
    expect((await get(DETAIL, `/${auditId}`, tutor)).status).toBe(200);
    clock.now = new Date(+NOW + DAY);
    expect((await get(DETAIL, `/${auditId}`, tutor)).status).toBe(404);
    expect((await detail(auditId, student)).shares).toMatchObject([{ state: 'expired' }]);

    const capped = await share(student, auditId, address, { expiresInDays: 90 });
    expect(capped.data).toMatchObject({ state: 'active', expiresAt: new Date(+NOW + 90 * DAY).toISOString() });
    clock.now = new Date(+NOW + 90 * DAY);
    expect((await get(DETAIL, `/${auditId}`, tutor)).status).toBe(404);
    expect((await share(student, auditId, address)).status).toBe(404);
  });

  it('renews the same share with five active, and refuses a sixth or a returning recipient', async () => {
    const auditId = await audit(student);
    const addresses = Array.from({ length: 5 }, (_, i) => `tutor${i}@ucab.edu.ve`);
    const shares = [];
    for (const recipient of addresses) shares.push((await share(student, auditId, recipient)).data);
    expect(await share(student, auditId, 'sexto@ucab.edu.ve')).toMatchObject({ status: 409, code: 'STATE_CONFLICT' });
    clock.now = new Date(+NOW + DAY);
    const renewed = await share(student, auditId, 'tutor0@ucab.edu.ve');
    expect(renewed).toMatchObject({ status: 201, data: { shareId: shares[0]?.shareId, createdAt: NOW.toISOString(), expiresAt: new Date(+NOW + 31 * DAY).toISOString() } });
    expect((await detail(auditId, student)).shares).toHaveLength(5);

    await revoke(student, auditId, shares[0]?.shareId ?? '');
    expect((await share(student, auditId, 'sexto@ucab.edu.ve')).status).toBe(201);
    expect((await share(student, auditId, 'tutor0@ucab.edu.ve')).status).toBe(409);
    await revoke(student, auditId, shares[1]?.shareId ?? '');
    expect(await share(student, auditId, 'tutor0@ucab.edu.ve')).toMatchObject({ status: 201, data: { shareId: shares[0]?.shareId, state: 'active' } });
  });

  it('counts simultaneous grants one by one', async () => {
    const auditId = await audit(student);
    const replies = await Promise.all(Array.from({ length: 7 }, (_, i) => share(student, auditId, `tutor${i}@ucab.edu.ve`)));
    expect(replies.map(r => r.status).sort((a, b) => a - b)).toEqual([201, 201, 201, 201, 201, 409, 409]);
  });

  it('checks the version, the address, the confirmation and the owner', async () => {
    const auditId = await audit(student);
    expect(await share(student, auditId, address, { expectedVersion: 2 })).toMatchObject({ status: 409, code: 'VERSION_OR_IDEMPOTENCY_CONFLICT' });
    for (const invalid of ['tutor@gmail.com', 'tutor@ucab.edu.ve.example.com', 'tutor@otra.ucab.edu.ve', 'sin-arroba.ucab.edu.ve']) {
      expect((await share(student, auditId, invalid)).status, invalid).toBe(422);
    }
    for (const expiresInDays of [0, 91]) expect((await share(student, auditId, address, { expiresInDays })).status).toBe(422);
    expect((await share(student, auditId, address, { confirmed: false })).status).toBe(403);
    expect((await share(person(), auditId, address)).status).toBe(404);
    expect((await detail(auditId, student)).shares).toEqual([]);
  });

  it('repeats a grant or a revocation without a second effect, and tells the state of an ended one', async () => {
    const auditId = await audit(student);
    const key = randomUUID();
    const first = await share(student, auditId, address, { key });
    clock.now = new Date(+NOW + 1000);
    expect((await share(student, auditId, address, { key })).data).toEqual(first.data);
    const { shareId } = first.data;
    const off = randomUUID();
    const revoked = await revoke(student, auditId, shareId, off);
    expect((await revoke(student, auditId, shareId, off)).data).toEqual(revoked.data);
    clock.now = new Date(+NOW + 5000);
    expect((await revoke(student, auditId, shareId)).data).toEqual(revoked.data);
    const [row] = await jobs.transaction(db => db.$queryRaw<{ revoked: Date }[]>`SELECT revoked FROM grupo2.audit_shares WHERE id=${shareId}`);
    expect(row?.revoked).toEqual(new Date(+NOW + 1000));

    const short = await share(student, auditId, 'breve@ucab.edu.ve', { expiresInDays: 1 });
    clock.now = new Date(+NOW + 2 * DAY);
    expect((await revoke(student, auditId, short.data.shareId)).data).toMatchObject({ state: 'expired' });
    const other = await audit(student, DOUBTFUL);
    expect((await revoke(student, other, shareId)).status).toBe(404);
  });
});

it('RC-08 · without verified addresses nobody can share or read as a recipient', async () => {
  const auditId = await audit(student);
  await share(student, auditId, address);
  const closed = await startSharing('rc08-closed', builder => { builder.overrideProvider(VERIFIED_EMAILS).useValue(null); });
  try {
    expect(await closed.share(student, auditId, address)).toMatchObject({ status: 503, code: 'DEPENDENCY_UNAVAILABLE' });
    expect((await closed.get(DETAIL, `/${auditId}`, tutor)).status).toBe(404);
    expect((await closed.get(LIST, '?relation=shared_with_me', tutor)).body).toMatchObject({ data: { items: [] }, meta: { completeness: 'partial' } });
    const { shares } = await detail(auditId, student);
    // Taking access away must always be possible.
    expect((await closed.write(REVOKE, student, { auditId, shareId: shares[0]?.shareId ?? '' })).status).toBe(200);
  } finally {
    await closed.close();
  }
});
