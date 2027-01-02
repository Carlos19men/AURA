import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW } from '../http/harness.js';
import { DELETE_ONE, startSharing } from './sharing-fixture.js';

const { clock, jobs, run, person, get, write, audit, share, close } = await startSharing('rc08r');
const DETAIL = 'refcheck_consultar_auditoria';
const TUTOR = 'tutor.demo@ucab.edu.ve';
let student = '';
let tutor = '';

const deleteOne = (sub: string, auditId: string, { expectedVersion = 1, key = randomUUID() as string } = {}) =>
  write(DELETE_ONE, sub, { auditId }, { query: { expectedVersion }, key });
const status = async (auditId: string, sub: string) => (await get(DETAIL, `/${auditId}`, sub)).status;

/** Every stored row that belongs to a student or names one of the given values, as text. */
const stored = (owner: string) => jobs.transaction(db => db.$queryRaw<{ source: string; row: string }[]>`
  SELECT 'audits' AS source, row_to_json(a)::text AS row FROM grupo2.audits a WHERE owner=${owner}
  UNION ALL SELECT 'references', row_to_json(r)::text FROM grupo2.audit_references r JOIN grupo2.audits a ON a.id=r.audit_id WHERE a.owner=${owner}
  UNION ALL SELECT 'inputs', row_to_json(i)::text FROM grupo2.audit_inputs i JOIN grupo2.jobs j ON j.id=i.job_id WHERE j.owner=${owner}
  UNION ALL SELECT 'receipts', row_to_json(t)::text FROM grupo2.receipts t WHERE subject=${owner}
  UNION ALL SELECT 'outbox', row_to_json(o)::text FROM grupo2.outbox o WHERE recipient=${owner}`);
const correct = async (sub: string, auditId: string) => {
  const { items } = (await get('refcheck_listar_referencias', `/${auditId}/referencias`, sub)).body.data as
    { items: { referenceId: string; candidates: { candidateId: string }[] }[] };
  const body = { expectedVersion: 1, decision: { kind: 'select_candidate', candidateId: items[0]?.candidates[0]?.candidateId } };
  return () => write('refcheck_resolver_referencia', sub, { auditId, referenceId: items[0]?.referenceId ?? '' }, { body });
};
const log = (sub?: string) => jobs.transaction(db => db.$queryRaw<Record<string, unknown>[]>`
  SELECT kind, deleted_audits, revoked_shares, external_revoked, revoke_owner FROM grupo2.deletion_log
  WHERE starts_with(request_id, ${run}) AND (${sub ?? null}::text IS NULL OR revoke_owner=${sub ?? null}::text) ORDER BY occurred, id`);

beforeEach(async () => {
  vi.restoreAllMocks();
  clock.now = NOW;
  student = person();
  tutor = person(TUTOR);
  await jobs.transaction(db => db.$executeRaw`DELETE FROM grupo2.deletion_log WHERE starts_with(request_id, ${run})`);
});
afterAll(close);

describe('RC-08 · deleting one audit', () => {
  it('removes the audit, its shares and every copy at once, and keeps the others', async () => {
    const auditId = await audit(student);
    const kept = await audit(student);
    await share(student, auditId, TUTOR);
    await share(student, kept, TUTOR);
    expect(await deleteOne(student, auditId, { expectedVersion: 2 })).toMatchObject({ status: 409, code: 'VERSION_OR_IDEMPOTENCY_CONFLICT' });
    expect((await deleteOne(person(), auditId)).status).toBe(404);
    const key = randomUUID();
    const reply = await deleteOne(student, auditId, { key });
    expect(reply).toMatchObject({ status: 200, data: { auditId, state: 'deleted' } });
    expect([await status(auditId, student), await status(auditId, tutor)]).toEqual([404, 404]);
    expect([await status(kept, student), await status(kept, tutor)]).toEqual([200, 200]);

    expect((await deleteOne(student, auditId, { key })).data).toEqual(reply.data);
    expect((await deleteOne(student, auditId)).status).toBe(404);
    const rows = await stored(student);
    // The polled job keeps the identifier for its seven days; here only the minimal receipt may.
    expect(rows.filter(({ row }) => row.includes(auditId)).map(({ source }) => source)).toEqual(['receipts']);
    expect(rows.filter(({ source, row }) => source === 'receipts' && row.includes(TUTOR))).toHaveLength(1);
    expect(await log()).toEqual([{ kind: 'audit', deleted_audits: 1, revoked_shares: 1, external_revoked: false, revoke_owner: null }]);
  });
});

it('RC-08 · deletes the stored answer of a correction together with its audit', async () => {
  const auditId = await audit(student);
  const kept = await audit(student);
  for (const id of [auditId, kept]) expect((await (await correct(student, id))()).status).toBe(200);
  const corrections = async () => (await stored(student)).filter(({ source, row }) => source === 'receipts' && row.includes('rawText')).length;
  expect(await corrections()).toBe(2);
  expect((await deleteOne(student, auditId, { expectedVersion: 2 })).status).toBe(200);
  expect(await corrections()).toBe(1);
});
