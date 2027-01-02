import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Jobs } from '../../src/operations/jobs.js';
import { REFERENCE_ANALYZER, type ReferenceAnalyzer } from '../../src/refcheck/intake/analyzer.js';
import type { AuditIntake } from '../../src/refcheck/intake/intake.js';
import { IntakeWorker } from '../../src/refcheck/intake/worker.js';
import type { LookupCache } from '../../src/refcheck/providers/cache.js';
import { DOCUMENT_CUSTODIAN, type DocumentCustodian } from '../../src/refcheck/retention/custodian.js';
import { Retention } from '../../src/refcheck/retention/retention.js';
import { APP_CONFIG } from '../../src/shared/config.js';
import { NOW } from '../http/harness.js';
import { DAY, DELETE_ALL, DELETE_ONE, DOUBTFUL, startSharing } from './sharing-fixture.js';

const { app, clock, jobs, worker, run, person, get, write, start, poll, audit, share, close } = await startSharing('rc08r');
const retention = app.get(Retention);
const custodian = app.get<DocumentCustodian>(DOCUMENT_CUSTODIAN);
const analyzer = app.get<ReferenceAnalyzer>(REFERENCE_ANALYZER);
const analyze = analyzer.analyze.bind(analyzer);
const DETAIL = 'refcheck_consultar_auditoria';
const TUTOR = 'tutor.demo@ucab.edu.ve';
let student = '';
let tutor = '';

const deleteOne = (sub: string, auditId: string, { expectedVersion = 1, key = randomUUID() as string } = {}) =>
  write(DELETE_ONE, sub, { auditId }, { query: { expectedVersion }, key });
const deleteAll = (sub: string, key: string = randomUUID()) => write(DELETE_ALL, sub, {}, { key });
const status = async (auditId: string, sub: string) => (await get(DETAIL, `/${auditId}`, sub)).status;

/** Every stored row that belongs to a student or names one of the given values, as text. */
const stored = (owner: string) => jobs.transaction(db => db.$queryRaw<{ source: string; row: string }[]>`
  SELECT 'audits' AS source, row_to_json(a)::text AS row FROM grupo2.audits a WHERE owner=${owner}
  UNION ALL SELECT 'references', row_to_json(r)::text FROM grupo2.audit_references r JOIN grupo2.audits a ON a.id=r.audit_id WHERE a.owner=${owner}
  UNION ALL SELECT 'inputs', row_to_json(i)::text FROM grupo2.audit_inputs i JOIN grupo2.jobs j ON j.id=i.job_id WHERE j.owner=${owner}
  UNION ALL SELECT 'receipts', row_to_json(t)::text FROM grupo2.receipts t WHERE subject=${owner}
  UNION ALL SELECT 'outbox', row_to_json(o)::text FROM grupo2.outbox o WHERE recipient=${owner}`);
/** What a deletion of all data may leave: receipts without content. */
const leftovers = async (owner: string) => [...new Set((await stored(owner)).map(({ source, row }) =>
  source === 'receipts' ? (JSON.parse(row) as { kind: string }).kind : source))].sort();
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

it.each(['one', 'all'])('RC-08 · repeating the start of an audit does not bring it back after deleting %s', async scope => {
  const key = randomUUID();
  const text = `${DOUBTFUL} PRIVATE`;
  const statusUrl = await start(student, text, key);
  await worker.tick();
  const auditId = (await poll(statusUrl, student)).resultRefs[0]?.resourceId ?? '';
  expect((await (scope === 'one' ? deleteOne(student, auditId) : deleteAll(student))).status).toBe(200);
  clock.now = new Date(+NOW + DAY - 1);
  expect(await start(student, text, key)).toBe(statusUrl);
  expect(await worker.tick()).toBe(false);
  expect((await get('refcheck_listar_auditorias', '', student)).body.data).toMatchObject({ items: [] });
  const rows = await stored(student);
  expect(rows.filter(({ source }) => ['audits', 'references', 'inputs'].includes(source))).toEqual([]);
  expect(JSON.stringify(rows)).not.toContain('PRIVATE');
});

describe('RC-08 · deleting all data', () => {
  it('accepts a student without data', async () => {
    expect(await deleteAll(student)).toMatchObject({ status: 200, data: { deletedAudits: 0, revokedShares: 0, externalAuthorizationsRevoked: true } });
  });

  it('deletes only the data of that student, counts what was visible and can be repeated', async () => {
    const other = person();
    const foreign = await audit(other);
    await share(other, foreign, TUTOR);
    const ids = [await audit(student), await audit(student)];
    for (const id of ids) await share(student, id, TUTOR);
    await share(student, ids[0]!, 'segundo@ucab.edu.ve');
    const key = randomUUID();
    const reply = await deleteAll(student, key);
    expect(reply.data).toEqual({ deletedAudits: 2, revokedShares: 3, externalAuthorizationsRevoked: true });
    for (const id of ids) expect([await status(id, student), await status(id, tutor)]).toEqual([404, 404]);
    expect([await status(foreign, other), await status(foreign, tutor)]).toEqual([200, 200]);
    expect(await leftovers(student)).toEqual([DELETE_ALL, 'refcheck_iniciar_auditoria']);
    expect(JSON.stringify(await stored(student))).not.toContain('@');

    // A repeated call must not reach what was created later.
    const later = await audit(student);
    expect((await deleteAll(student, key)).data).toEqual(reply.data);
    expect(await status(later, student)).toBe(200);
    expect(await log()).toEqual([{ kind: 'all_data', deleted_audits: 2, revoked_shares: 3, external_revoked: true, revoke_owner: null }]);
  });

  it('also removes an expired audit that the hourly purge has not reached, without counting it', async () => {
    await share(student, await audit(student), TUTOR);
    clock.now = new Date(+NOW + 90 * DAY);
    expect((await deleteAll(student)).data).toMatchObject({ deletedAudits: 0, revokedShares: 0 });
    expect((await stored(student)).filter(({ source }) => source === 'audits')).toEqual([]);
  });

  it('stops a queued audit and drops its text', async () => {
    const statusUrl = await start(student);
    expect((await deleteAll(student)).data).toMatchObject({ deletedAudits: 0 });
    expect(await poll(statusUrl, student)).toMatchObject({ status: 'failed', resultRefs: [], error: { code: 'STATE_CONFLICT', retryable: false } });
    expect((await stored(student)).filter(({ source }) => source === 'inputs')).toEqual([]);
    expect(await worker.tick()).toBe(false);
    expect((await stored(student)).filter(({ source }) => source === 'audits')).toEqual([]);
  });

  it('stops an audit in progress, which can no longer publish', async () => {
    const statusUrl = await start(student);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(analyzer, 'analyze').mockImplementationOnce(async (entries, style) => {
      // The worker already has the text and will not report again before publishing.
      const result = await analyze(entries, style, () => Promise.resolve());
      expect((await deleteAll(student)).status).toBe(200);
      return result;
    });
    await worker.tick();
    expect(await poll(statusUrl, student)).toMatchObject({ status: 'failed', error: { code: 'STATE_CONFLICT' } });
    const left = await stored(student);
    expect(await leftovers(student)).toEqual(['outbox', DELETE_ALL, 'refcheck_iniciar_auditoria']);
    expect(left.find(({ source }) => source === 'outbox')?.row).toContain('"auditId": null');
    // The student can work again.
    expect(await status(await audit(student), student)).toBe(200);
  });

  it('leaves nothing behind when a publication and the deletion collide', async () => {
    for (let i = 0; i < 5; i++) {
      const owner = person();
      await start(owner);
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const [, reply] = await Promise.all([worker.tick(), deleteAll(owner)]);
      expect(reply.status).toBe(200);
      const sources = (await stored(owner)).map(({ source }) => source);
      expect(sources.filter(source => ['audits', 'references', 'inputs'].includes(source))).toEqual([]);
    }
  });

  it('leaves no copy of a correction that was being saved', async () => {
    for (let i = 0; i < 5; i++) {
      const owner = person();
      const auditId = await audit(owner);
      const save = await correct(owner, auditId);
      const [saved, reply] = await Promise.all([save(), deleteAll(owner)]);
      expect([200, 404]).toContain(saved.status);
      expect(reply.status).toBe(200);
      expect(await leftovers(owner)).toEqual([DELETE_ALL, 'refcheck_iniciar_auditoria']);
    }
  });

  it('allows five an hour', async () => {
    for (let i = 0; i < 5; i++) expect((await deleteAll(student)).status).toBe(200);
    const sixth = await deleteAll(student);
    expect([sixth.status, sixth.code, sixth.headers.get('retry-after')]).toEqual([429, 'RATE_LIMITED', '3600']);
    clock.now = new Date(+NOW + 3600_000);
    expect((await deleteAll(student)).status).toBe(200);
  });

  it('counts simultaneous deletions one by one', async () => {
    const replies = await Promise.all(Array.from({ length: 7 }, () => deleteAll(student)));
    expect(replies.map(r => r.status).sort((a, b) => a - b)).toEqual([200, 200, 200, 200, 200, 429, 429]);
  });
});

describe('RC-08 · document permissions', () => {
  it('deletes the data although the custodian is down, says so and retries until it confirms', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const auditId = await audit(student);
    const call = vi.spyOn(custodian, 'revokeAll').mockRejectedValue(new Error(`PRIVATE ${student}`));
    const key = randomUUID();
    const reply = await deleteAll(student, key);
    expect(reply).toMatchObject({ status: 200, data: { deletedAudits: 1, externalAuthorizationsRevoked: false } });
    expect(await status(auditId, student)).toBe(404);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(student);

    clock.now = new Date(+NOW + 3600_000);
    await retention.purge();
    expect(await log(student)).toHaveLength(1);
    call.mockResolvedValue();
    await retention.purge();
    // Only what was granted before the deletion: the student may have connected again since then.
    expect(call).toHaveBeenLastCalledWith(student, NOW, expect.any(AbortSignal));
    expect(await log()).toEqual([{ kind: 'all_data', deleted_audits: 1, revoked_shares: 0, external_revoked: true, revoke_owner: null }]);
    const calls = call.mock.calls.length;
    await retention.purge();
    expect(call).toHaveBeenCalledTimes(calls);
    expect((await deleteAll(student, key)).data).toEqual(reply.data);
  });

  it('reaches every student although the revocation of one always fails', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const call = vi.spyOn(custodian, 'revokeAll').mockRejectedValue(new Error('down'));
    const other = person();
    await deleteAll(student);
    clock.now = new Date(+NOW + 1000);
    await deleteAll(other);
    call.mockImplementation(owner => owner === student ? Promise.reject(new Error('gone')) : Promise.resolve());
    clock.now = new Date(+NOW + 3600_000);
    await retention.purge();
    expect(await log(student)).toHaveLength(1);
    expect(await log(other)).toEqual([]);
  });

  it('stops asking a slow custodian after a while and goes on with the others the next hour', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const call = vi.spyOn(custodian, 'revokeAll').mockRejectedValue(new Error('down'));
    const people = [student, person(), person()];
    for (const [i, sub] of people.entries()) {
      clock.now = new Date(+NOW + i * 1000);
      await deleteAll(sub);
    }
    call.mockClear();
    let elapsed = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => elapsed);
    // Each answer takes six seconds, so a pass of ten has room for two.
    call.mockImplementation(() => { elapsed += 6000; return Promise.reject(new Error('down')); });
    const asked = () => call.mock.calls.map(([owner]) => people.indexOf(owner));
    clock.now = new Date(+NOW + 3600_000);
    await retention.purge();
    expect(asked()).toEqual([0, 1]);
    clock.now = new Date(+NOW + 2 * 3600_000);
    await retention.purge();
    expect(asked()).toEqual([0, 1, 2, 0]);
  });

  describe('the same call twice', () => {
    /** Starts a deletion that stays in the custodian until `settle`. */
    const held = async (key: string) => {
      let settle: (error?: Error) => void = () => undefined;
      const call = vi.spyOn(custodian, 'revokeAll').mockImplementation(() => new Promise((resolve, reject) => {
        settle = error => { if (error) reject(error); else resolve(); };
      }));
      const first = deleteAll(student, key);
      await vi.waitFor(() => { expect(call).toHaveBeenCalledOnce(); });
      return { call, first, settle: (error?: Error) => { settle(error); } };
    };

    it.each([[true, undefined], [false, new Error('down')]])('gives both the answer of the custodian: %s', async (confirmed, error) => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const key = randomUUID();
      const { call, first, settle } = await held(key);
      let answered = false;
      const second = deleteAll(student, key).finally(() => { answered = true; });
      await sleep(300);
      expect(answered).toBe(false);
      settle(error);
      const replies = await Promise.all([first, second]);
      expect(replies.map(({ data }) => data)).toEqual(Array(2).fill({ deletedAudits: 0, revokedShares: 0, externalAuthorizationsRevoked: confirmed }));
      expect((await deleteAll(student, key)).data).toEqual(replies[0].data);
      expect(call).toHaveBeenCalledOnce();
    });

    it('gives both the same answer in time when the custodian hangs', async () => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const key = randomUUID();
      const before = performance.now();
      const { first } = await held(key);
      const replies = await Promise.all([first, deleteAll(student, key)]);
      expect(performance.now() - before).toBeLessThan(2900);
      expect(replies.map(({ data }) => data)).toEqual(Array(2).fill({ deletedAudits: 0, revokedShares: 0, externalAuthorizationsRevoked: false }));
    });

    it('answers a retry in time when the process of the first call is gone, and keeps that answer', async () => {
      const key = randomUUID();
      expect((await deleteAll(student, key)).status).toBe(200);
      // What the first call leaves when it ends before the custodian answers.
      await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.receipts SET result=jsonb_set(result,'{externalAuthorizationsRevoked}','null') WHERE subject=${student}`);
      const before = performance.now();
      const retry = await deleteAll(student, key);
      expect(performance.now() - before).toBeLessThan(2900);
      expect(retry.data).toEqual({ deletedAudits: 0, revokedShares: 0, externalAuthorizationsRevoked: false });
      expect((await deleteAll(student, key)).data).toEqual(retry.data);
    });

    it('a late confirmation does not change an answer that was already given', async () => {
      const key = randomUUID();
      const { first, settle } = await held(key);
      await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.receipts SET result=jsonb_set(result,'{externalAuthorizationsRevoked}','false') WHERE subject=${student}`);
      settle();
      expect((await first).data).toMatchObject({ externalAuthorizationsRevoked: false });
      // The permissions are gone anyway, so nothing is left to retry.
      expect(await log()).toMatchObject([{ external_revoked: true, revoke_owner: null }]);
    });
  });

  it('survives a custodian that throws instead of rejecting', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(custodian, 'revokeAll').mockImplementation(() => { throw new Error('broken'); });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      expect((await deleteAll(student)).data).toMatchObject({ externalAuthorizationsRevoked: false });
      await sleep(1700);
    } finally {
      process.off('unhandledRejection', unhandled);
    }
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('does not wait for a custodian that hangs', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(custodian, 'revokeAll').mockReturnValue(new Promise(() => undefined));
    const before = performance.now();
    expect((await deleteAll(student)).data).toMatchObject({ externalAuthorizationsRevoked: false });
    expect(performance.now() - before).toBeLessThan(2900);
  });

  it('never claims a revocation without a custodian, and keeps no name to retry', async () => {
    const closed = await startSharing('rc08r-none', builder => { builder.overrideProvider(DOCUMENT_CUSTODIAN).useValue(null); });
    try {
      expect((await closed.write(DELETE_ALL, student, {})).data).toMatchObject({ externalAuthorizationsRevoked: false });
      expect(await log(student)).toEqual([]);
    } finally {
      await closed.close();
    }
  });
});

describe('RC-08 · retention', () => {
  const ended = async (auditId: string) => (await jobs.transaction(db => db.$queryRaw<{ recipient: string }[]>`
    SELECT recipient FROM grupo2.audit_shares WHERE audit_id=${auditId} ORDER BY recipient`)).map(({ recipient }) => recipient.split('@')[0]);

  it('runs with the hourly purge of the worker', async () => {
    const purge = vi.fn(() => Promise.resolve());
    const idle = { processNext: () => Promise.resolve(false) } as unknown as AuditIntake;
    const background = new IntakeWorker(idle, { purge } as unknown as Jobs, { purge: () => Promise.resolve() } as unknown as LookupCache, { purge } as unknown as Retention, app.get(APP_CONFIG));
    background.start();
    await vi.waitFor(() => { expect(purge).toHaveBeenCalledTimes(2); });
    await background.onModuleDestroy();
  });

  it('goes on with audits and with the other steps when one step of the purge fails', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const processNext = vi.fn(() => Promise.resolve(false));
    const failing = { purge: vi.fn(() => Promise.reject(new Error(`PRIVATE ${student}`))) };
    const background = new IntakeWorker({ processNext } as unknown as AuditIntake, failing as unknown as Jobs, failing as unknown as LookupCache, failing as unknown as Retention, app.get(APP_CONFIG));
    background.start();
    await vi.waitFor(() => { expect(processNext).toHaveBeenCalled(); });
    await background.onModuleDestroy();
    expect(failing.purge).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(error.mock.calls)).not.toContain('PRIVATE');

    const auditId = await audit(student);
    await share(student, auditId, TUTOR, { expiresInDays: 1 });
    clock.now = new Date(+NOW + 31 * DAY);
    vi.spyOn(jobs, 'transaction').mockRejectedValueOnce(new Error('PRIVATE'));
    await retention.purge();
    expect(await ended(auditId)).toEqual([]);
    expect(error).toHaveBeenLastCalledWith('purge=audits type=Error');
  });

  it('does not lock a deletion while it clears expired records', async () => {
    const auditId = await audit(student);
    await share(student, auditId, TUTOR);
    await jobs.transaction(async db => {
      await db.$executeRaw`UPDATE grupo2.receipts SET expires=${NOW} WHERE subject=${student}`;
      await db.$executeRaw`UPDATE grupo2.outbox SET occurred_at=${new Date(+NOW - 8 * DAY)} WHERE recipient=${student}`;
    });
    // Holds the event as a deletion does, then asks for the receipts that the purge cleared first.
    await jobs.transaction(async db => {
      await db.$executeRaw`DELETE FROM grupo2.outbox WHERE recipient=${student}`;
      const purging = jobs.purge();
      purging.catch(() => undefined);
      await sleep(300);
      await db.$executeRaw`DELETE FROM grupo2.receipts WHERE subject=${student}`;
      return { purging };
    }).then(({ purging }) => purging);
  });

  it('deletes an audit when it expires and not before', async () => {
    const auditId = await audit(student);
    clock.now = new Date(+NOW + 90 * DAY - 1);
    await retention.purge();
    expect(await status(auditId, student)).toBe(200);
    clock.now = new Date(+NOW + 90 * DAY);
    await retention.purge();
    expect((await stored(student)).filter(({ source }) => ['audits', 'references'].includes(source))).toEqual([]);
  });

  it('forgets a recipient 30 days after the share ended, whichever way it ended', async () => {
    const auditId = await audit(student);
    const revoked = await share(student, auditId, 'retirado@ucab.edu.ve', { expiresInDays: 90 });
    await share(student, auditId, 'vencido@ucab.edu.ve', { expiresInDays: 1 });
    await share(student, auditId, 'vigente@ucab.edu.ve', { expiresInDays: 90 });
    await write('refcheck_revocar_comparticion', student, { auditId, shareId: revoked.data.shareId });
    clock.now = new Date(+NOW + 30 * DAY - 1);
    await retention.purge();
    expect(await ended(auditId)).toEqual(['retirado', 'vencido', 'vigente']);
    clock.now = new Date(+NOW + 30 * DAY);
    await retention.purge();
    expect(await ended(auditId)).toEqual(['vencido', 'vigente']);
    clock.now = new Date(+NOW + 31 * DAY);
    await retention.purge();
    expect(await ended(auditId)).toEqual(['vigente']);
  });

  it('keeps the deletion record for 30 days and reports a revocation that nobody confirmed', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(custodian, 'revokeAll').mockRejectedValue(new Error('down'));
    await deleteAll(student);
    clock.now = new Date(+NOW + 30 * DAY - 1);
    await retention.purge();
    expect(await log()).toHaveLength(1);
    expect(error).not.toHaveBeenCalled();
    clock.now = new Date(+NOW + 30 * DAY);
    await retention.purge();
    expect(await log()).toEqual([]);
    expect(error.mock.calls).toEqual([['1 document revocations were not confirmed in 30 days']]);
  });
});
