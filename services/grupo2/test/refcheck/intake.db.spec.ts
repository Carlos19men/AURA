import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoogleDocuments } from '../../src/refcheck/documents/google.js';
import { DOCUMENT_READER, type DocumentReader, type LocalDocuments } from '../../src/refcheck/documents/reader.js';
import { CONFIRMATIONS, type LocalConfirmations } from '../../src/shared/confirmations.js';
import { fingerprint } from '../../src/shared/fingerprint.js';
import { ProblemException } from '../../src/shared/problem.js';
import { Jobs } from '../../src/operations/jobs.js';
import { REFERENCE_ANALYZER, type ReferenceAnalyzer } from '../../src/refcheck/intake/analyzer.js';
import { IntakeWorker } from '../../src/refcheck/intake/worker.js';
import { contractError, NOW, startApp, tokenFor } from '../http/harness.js';

const START = 'refcheck_iniciar_auditoria';
const RESOLVE = 'refcheck_resolver_referencia';
const EXPORT = 'refcheck_exportar_bibliografia';
const CITATIONS = 'refcheck_consultar_cruce_citas';
const POLL = 'refcheck_consultar_operacion';
const HOUR = 60 * 60 * 1000;

const url = process.env.G2_TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('G2_TEST_DATABASE_URL must name a disposable database ending in _test');

const { app, clock, send, close } = await startApp({ env: { GRUPO2_MODE: 'local', DATABASE_URL: url }, doubles: false, limited: false });
const jobs: Jobs = app.get(Jobs);
const worker = app.get(IntakeWorker);
const analyzer = app.get<ReferenceAnalyzer>(REFERENCE_ANALYZER);

const analyzeLocally = analyzer.analyze.bind(analyzer);
const run = `rc01-${randomUUID()}`;
let student = '';

const bearer = (id: typeof START | typeof POLL | typeof CITATIONS | typeof RESOLVE | typeof EXPORT, sub: string) => {
  const iat = Math.floor(clock.now.getTime() / 1000);
  return { authorization: `Bearer ${tokenFor(id, { sub, iat, nbf: iat, exp: iat + 120 })}` };
};
const list = (length: number) => Array.from({ length }, (_, i) => `Autor, A. (2020). Obra ${i + 1}.`).join('\n');
const start = (text: string, { key = randomUUID() as string, sub = student } = {}) =>
  send('POST', '/api/v1/refcheck/auditorias', { ...bearer(START, sub), 'idempotency-key': key }, { label: null, styleHint: 'auto', source: { kind: 'pasted_references', text } });
const jobOf = (reply: { body: { data?: unknown } }) => reply.body.data as { operationId: string; status: string; statusUrl: string };
interface Polled {
  status: string;
  progress: { completed: number; total: number | null; unit: string };
  resultRefs: { kind: string; resourceId: string }[];
  error: { code: string; retryable: boolean } | null;
}
const poll = async (statusUrl: string, sub = student) => {
  const reply = await send('GET', statusUrl, bearer(POLL, sub));
  if (reply.status === 200) expect(contractError(POLL, 200, reply.body)).toBeNull();
  return { status: reply.status, data: reply.body.data as Polled };
};
const count = async (table: 'jobs' | 'audits' | 'audit_inputs', sub = student) => {
  const rows = await jobs.transaction((db) => {
    if (table === 'jobs') return db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM grupo2.jobs WHERE owner=${sub}`;
    if (table === 'audits') return db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM grupo2.audits WHERE owner=${sub}`;
    return db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM grupo2.audit_inputs i JOIN grupo2.jobs j ON j.id=i.job_id WHERE j.owner=${sub}`;
  });
  return rows[0]?.n;
};

beforeEach(() => {
  vi.restoreAllMocks();
  clock.now = NOW;
  student = `${run}-${randomUUID()}`;
});

afterAll(async () => {
  await jobs.transaction(async (db) => {
    await db.$executeRaw`DELETE FROM grupo2.outbox WHERE starts_with(recipient, ${run})`;
    await db.$executeRaw`DELETE FROM grupo2.audits WHERE starts_with(owner, ${run})`;
    await db.$executeRaw`DELETE FROM grupo2.receipts WHERE starts_with(subject, ${run})`;
    await db.$executeRaw`DELETE FROM grupo2.jobs WHERE starts_with(owner, ${run})`;
  });
  await close();
});

describe('RC-04 · resolve and export', () => {
  it('commits one resolution and one summary change for two concurrent versions', async () => {
    const { statusUrl } = jobOf(await start('Ríos, P. (2019). Datos en redes.'));
    await worker.tick();
    const auditId = (await poll(statusUrl)).data.resultRefs[0]?.resourceId;
    if (!auditId) throw new Error('Audit missing');
    const [row] = await jobs.transaction(db => db.$queryRaw<{ id: string; candidate: string }[]>`
      SELECT id, diagnosis #>> '{candidates,0,candidateId}' AS candidate FROM grupo2.audit_references
      WHERE audit_id=${auditId} AND position=1`);
    if (!row) throw new Error('Reference missing');
    const path = { auditId, referenceId: row.id };
    const body = { expectedVersion: 1, decision: { kind: 'select_candidate', candidateId: row.candidate } };
    const grants = app.get<LocalConfirmations>(CONFIRMATIONS);
    const headers = (subject: string) => {
      const confirmationId = randomUUID();
      grants.grant(confirmationId, { subject, operationId: RESOLVE,
        inputFingerprint: fingerprint({ path, query: {}, body }), expiresAt: new Date(clock.now.getTime() + 60000) });
      return { ...bearer(RESOLVE, subject), 'idempotency-key': randomUUID(), 'x-confirmation-id': confirmationId };
    };
    const root = '/api/v1/refcheck/auditorias/' + auditId;
    const write = (auth: Record<string, string>) => send('PUT', root + '/referencias/' + row.id + '/resolucion', auth, body);
    const read = (subject: string) => send('GET', root + '/bibliografia?style=apa', bearer(EXPORT, subject));
    const other = student + '-other';
    expect((await read(other)).status).toBe(404);
    expect((await write(headers(other))).status).toBe(404);
    expect((await write({ ...bearer(RESOLVE, student), 'idempotency-key': randomUUID() })).status).toBe(403);
    expect((await read(student)).body.data).toMatchObject({ auditVersion: 1 });
    const first = headers(student);
    const second = headers(student);
    const [one, two] = await Promise.all([write(first), write(second)]);
    expect([one.status, two.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const winner = one.status === 200 ? one : two;
    expect(contractError(RESOLVE, 200, winner.body)).toBeNull();
    expect(winner.body.data).toMatchObject({ version: 2, statusBasis: 'student_resolution' });
    const replay = await write(one.status === 200 ? first : second);
    expect(replay.body.data).toEqual(winner.body.data);
    const exported = await read(student);
    expect(contractError(EXPORT, 200, exported.body)).toBeNull();
    expect(exported.body.data).toMatchObject({ auditVersion: 2, entries: [{ basis: 'official_record' }] });
    const [updated] = await jobs.transaction(db => db.$queryRaw<unknown[]>`
      SELECT analysis->'summary' AS summary FROM grupo2.audits WHERE id=${auditId}`);
    expect(updated).toMatchObject({ summary: { total: 1, byStatus: { doubtful: 0, with_discrepancies: 1 } } });
  });
});

describe('analysis and citation check', () => {
  const selection = { kind: 'google_docs', connectionId: 'demo-local', externalDocumentId: 'demo-ieee' };
  const reader = app.get<LocalDocuments>(DOCUMENT_READER);
  const submitDocument = () => send('POST', '/api/v1/refcheck/auditorias',
    { ...bearer(START, student), 'idempotency-key': randomUUID() }, { label: null, styleHint: 'auto', source: selection });

  it('publishes diagnostics and grouped markers only to the owner', async () => {
    vi.spyOn(reader, 'authorize').mockImplementation((owner) => {
      if (owner !== student) throw new ProblemException('EXTERNAL_AUTHORIZATION_REQUIRED');
    });
    const reply = await submitDocument();
    expect(reply.status).toBe(202);
    await worker.tick();
    const { data } = await poll(jobOf(reply).statusUrl);
    expect(data.status).toBe('succeeded');
    const url = '/api/v1/refcheck/auditorias/' + data.resultRefs[0]?.resourceId + '/citas';
    const check = await send('GET', url, bearer(CITATIONS, student));
    expect(contractError(CITATIONS, 200, check.body)).toBeNull();
    expect(check.body.data).toMatchObject({ applicable: true, citationsWithoutReference: [{ marker: '[3]', occurrences: 2 }],
      uncitedReferences: [{ position: 2 }] });
    expect((await send('GET', url, bearer(CITATIONS, student + '-other'))).status).toBe(404);
    const saved = await jobs.transaction(db => db.$queryRaw<unknown[]>`SELECT a.analysis, a.citations, a.citations_without_reference, r.diagnosis, r.raw_text
      FROM grupo2.audits a JOIN grupo2.audit_references r ON a.id=r.audit_id WHERE a.owner=${student} ORDER BY r.position`);
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatchObject({ citations_without_reference: 2, analysis: { summary: { total: 2 } }, diagnosis: { status: 'verified' } });
    expect(JSON.stringify(saved)).not.toContain('Texto de demostración');
    expect(await count('audit_inputs')).toBe(0);
  });

  it('reports unsupported or incomplete citation groups without exposing text or internal flags', async () => {
    vi.spyOn(reader, 'authorize').mockImplementation(() => undefined);
    vi.spyOn(reader, 'read').mockReturnValue([
      'PRIVADO [1, 2] y [3-1].', 'Referencias',
      '[1] A. Vega, “Redes del Orinoco”, 2022.', '[2] B. Paz, “Mapas de Caracas”, 2020.',
    ].join('\n'));
    const reply = await submitDocument();
    expect(reply.status).toBe(202);
    await worker.tick();
    const { data } = await poll(jobOf(reply).statusUrl);
    const url = '/api/v1/refcheck/auditorias/' + data.resultRefs[0]?.resourceId + '/citas';
    const result = await send('GET', url, bearer(CITATIONS, student));
    expect(result.status).toBe(200);
    expect(contractError(CITATIONS, 200, result.body)).toBeNull();
    expect(result.body.data).toMatchObject({ applicable: true, uncitedReferences: [], truncated: false });
    expect(result.body.meta?.completeness).toBe('partial');
    expect(JSON.stringify(result.body)).not.toContain('PRIVADO');
  });

  it.each([
    ['success', null], ['missing_section', 'REFERENCES_SECTION_NOT_FOUND'], ['invalid_refs', 'NO_PARSEABLE_REFERENCES'],
    ['revoked', 'EXTERNAL_AUTHORIZATION_REQUIRED'], ['outage', 'DEPENDENCY_UNAVAILABLE'],
  ])('keeps the Google manuscript out of storage and logs on %s', async (mode, code) => {
    const sentinel = `private-${randomUUID()}`;
    const revoke = new AbortController();
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const injected = app.get<DocumentReader>(DOCUMENT_READER);
    const google = new GoogleDocuments(async () => ({
      ...selection, owner: student, signal: revoke.signal, expiresAt: Date.now() + 60_000,
      async get() {
        if (mode === 'outage') throw new Error(sentinel);
        const lines = [sentinel + ' [1] [3] [3].\n'];
        if (mode !== 'missing_section') lines.push('Referencias\n', mode === 'invalid_refs' ? 'Sin evidencia.\n' : '[1] A. Vega, “Redes del Orinoco”, 2022.\n');
        const content = lines.map(text => ({ paragraph: { elements: [{ textRun: { content: text } }] } }));
        if (mode === 'revoked') revoke.abort(new Error(sentinel));
        return Response.json({ documentId: selection.externalDocumentId, tabs: [{ documentTab: { body: { content } } }] });
      },
    }));
    vi.spyOn(injected, 'authorize').mockImplementation(google.authorize.bind(google));
    vi.spyOn(injected, 'read').mockImplementation(google.read.bind(google));
    const reply = await submitDocument();
    expect(reply.status).toBe(202);
    const input = await jobs.transaction(db => db.$queryRaw<unknown[]>`SELECT i.text, i.selection
      FROM grupo2.audit_inputs i WHERE job_id=${jobOf(reply).operationId}`);
    expect(input).toEqual([{ text: null, selection }]);
    await worker.tick();
    const { data } = await poll(jobOf(reply).statusUrl);
    if (code) expect(data).toMatchObject({ status: 'failed', resultRefs: [], error: { code } });
    else expect(data.status).toBe('succeeded');
    expect(await count('audit_inputs')).toBe(0);
    expect(await count('audits')).toBe(mode === 'success' ? 1 : 0);
    const saved = await jobs.transaction(db => db.$queryRaw<unknown[]>`
      SELECT row_to_json(j)::text FROM grupo2.jobs j WHERE owner=${student}
      UNION ALL SELECT row_to_json(o)::text FROM grupo2.outbox o WHERE recipient=${student}
      UNION ALL SELECT row_to_json(t)::text FROM grupo2.receipts t WHERE subject=${student}
      UNION ALL SELECT row_to_json(a)::text FROM grupo2.audits a WHERE owner=${student}
      UNION ALL SELECT row_to_json(r)::text FROM grupo2.audit_references r JOIN grupo2.audits a ON r.audit_id=a.id WHERE a.owner=${student}`);
    expect(JSON.stringify([saved, data, log.mock.calls, warn.mock.calls]).includes(sentinel)).toBe(false);
  });

  it('does not publish when consent is revoked after admission', async () => {
    const grant = vi.spyOn(reader, 'authorize').mockImplementation(() => undefined);
    const reply = await submitDocument();
    expect(reply.status).toBe(202);
    grant.mockImplementation(() => { throw new ProblemException('EXTERNAL_AUTHORIZATION_REQUIRED'); });
    await worker.tick();
    const { data } = await poll(jobOf(reply).statusUrl);
    expect(data).toMatchObject({ status: 'failed', error: { code: 'EXTERNAL_AUTHORIZATION_REQUIRED' } });
    expect([await count('audits'), await count('audit_inputs')]).toEqual([0, 0]);
  });
});

describe('starting an audit from pasted text', () => {
  it('accepts three entries, reports progress and ends in one audit', async () => {
    const reply = await start(list(3));
    expect(reply.status).toBe(202);
    expect(contractError(START, 202, reply.body)).toBeNull();
    const { statusUrl } = jobOf(reply);
    expect((await poll(statusUrl)).data).toMatchObject({ status: 'queued', progress: { completed: 0, total: null, unit: 'references' } });

    vi.spyOn(analyzer, 'analyze').mockImplementationOnce(async (_entries, _style, report) => {
      await report(1);
      clock.now = new Date(clock.now.getTime() + 2000);
      expect((await poll(statusUrl)).data).toMatchObject({ status: 'processing', progress: { completed: 1, total: 3 }, resultRefs: [] });
      await report(2);
      clock.now = new Date(clock.now.getTime() + 2000);
      expect((await poll(statusUrl)).data.progress.completed).toBe(2);
      return analyzeLocally(_entries, _style, report);
    });
    expect(await worker.tick()).toBe(true);

    const { data } = await poll(statusUrl);
    expect(data).toMatchObject({ status: 'succeeded', progress: { completed: 3, total: 3 }, error: null });
    expect(data.resultRefs).toMatchObject([{ kind: 'audit' }]);
    const auditId = data.resultRefs[0]?.resourceId;
    const audits = await jobs.transaction((db) => db.$queryRaw<unknown[]>`SELECT id, version, source_kind, citation_applicable, citations_without_reference, uncited_references FROM grupo2.audits WHERE owner=${student}`);
    expect(audits).toEqual([{ id: auditId, version: 1, source_kind: 'pasted_references', citation_applicable: false, citations_without_reference: null, uncited_references: null }]);
    const references = await jobs.transaction((db) => db.$queryRaw<{ position: number; raw_text: string }[]>`SELECT position, raw_text FROM grupo2.audit_references WHERE audit_id=${auditId} ORDER BY position`);
    expect(references).toEqual(list(3).split('\n').map((raw_text, i) => ({ position: i + 1, raw_text })));
    expect(await count('audit_inputs')).toBe(0);
    expect(await worker.tick()).toBe(false);
  });

  it('returns the same job for the same key, before and after it ends', async () => {
    const key = randomUUID();
    const [first, second] = await Promise.all([start(list(1), { key }), start(list(1), { key })]);
    expect(jobOf(second)).toEqual(jobOf(first));
    await worker.tick();
    expect(jobOf(await start(list(1), { key }))).toEqual(jobOf(first));
    expect([await count('jobs'), await count('audits')]).toEqual([1, 1]);
  });

  it('hides the job from another student', async () => {
    const { statusUrl } = jobOf(await start(list(1)));
    expect((await poll(statusUrl, `${student}-other`)).status).toBe(404);
    await worker.tick();
  });

  it('allows one audit in progress, also when different requests race', async () => {
    const replies = await Promise.all(Array.from({ length: 4 }, (_, i) => start(list(i + 1))));
    expect(replies.map((reply) => reply.status).sort((a, b) => a - b)).toEqual([202, 409, 409, 409]);
    expect(replies.find((reply) => reply.status === 409)?.body.code).toBe('STATE_CONFLICT');
    expect([await count('jobs'), await count('audit_inputs')]).toEqual([1, 1]);
    await worker.tick();
    expect((await start(list(1))).status).toBe(202);
    await worker.tick();
  });

  it('allows five starts an hour and says when the next one is possible', async () => {
    const key = randomUUID();
    for (let i = 0; i < 5; i++) {
      expect((await start(list(1), i === 0 ? { key } : {})).status).toBe(202);
      await worker.tick();
      clock.now = new Date(clock.now.getTime() + 60_000);
    }
    const sixth = await start(list(1));
    expect([sixth.status, sixth.body.code, sixth.headers.get('retry-after')]).toEqual([429, 'RATE_LIMITED', String(55 * 60)]);
    expect((await start(list(1), { key })).status).toBe(202);
    expect((await start(list(1), { sub: `${student}-other` })).status).toBe(202);
    await worker.tick();
    clock.now = new Date(NOW.getTime() + HOUR);
    expect((await start(list(1))).status).toBe(202);
    await worker.tick();
  });

  it.each([
    ['NO_PARSEABLE_REFERENCES', 'hola, ¿me ayudas?'],
    ['TOO_MANY_REFERENCES', list(301)],
  ])('fails the job with %s and creates no audit', async (code, text) => {
    const { statusUrl } = jobOf(await start(text));
    await worker.tick();
    expect((await poll(statusUrl)).data).toMatchObject({ status: 'failed', resultRefs: [], error: { code, retryable: false } });
    expect([await count('audits'), await count('audit_inputs')]).toEqual([0, 0]);
  });

  it('fails after 600 s, frees the student and drops the text', async () => {
    const { statusUrl } = jobOf(await start(list(1)));
    clock.now = new Date(NOW.getTime() + 600_000);
    expect((await start(list(1))).status).toBe(202);
    await worker.tick();
    expect((await poll(statusUrl)).data.error?.code).toBe('PROCESSING_DEADLINE_EXCEEDED');
    expect([await count('audits'), await count('audit_inputs')]).toEqual([1, 0]);
  });

  it('recovers a job whose worker stopped, without a second audit', async () => {
    const { statusUrl } = jobOf(await start(list(2)));
    let lost: unknown;
    vi.spyOn(analyzer, 'analyze').mockImplementationOnce(async (_entries, _style, report) => {
      clock.now = new Date(clock.now.getTime() + 31_000);
      await worker.tick();
      lost = await report(1).catch((error: unknown) => error);
      return analyzeLocally(_entries, _style, report);
    });
    await worker.tick();
    expect(lost).toBeInstanceOf(Error);
    expect((await poll(statusUrl)).data.status).toBe('succeeded');
    expect(await count('audits')).toBe(1);
  });

  it('recovers a job that stopped after partial progress', async () => {
    const { statusUrl } = jobOf(await start(list(3)));
    const analyze = vi.spyOn(analyzer, 'analyze');
    analyze.mockImplementationOnce(async (_entries, _style, report) => {
      await report(2);
      clock.now = new Date(clock.now.getTime() + 31_000);
      analyze.mockImplementationOnce(async (_again, _hint, recovered) => {
        await recovered(1);
        expect((await poll(statusUrl)).data.progress).toMatchObject({ completed: 2, total: 3 });
        return analyzeLocally(_again, _hint, recovered);
      });
      await worker.tick();
      return analyzeLocally(_entries, _style, report);
    });
    await worker.tick();
    expect((await poll(statusUrl)).data).toMatchObject({ status: 'succeeded', progress: { completed: 3, total: 3 } });
    expect(await count('audits')).toBe(1);
  });

  it('hides the cause of an unexpected failure', async () => {
    const { statusUrl } = jobOf(await start(list(1)));
    vi.spyOn(analyzer, 'analyze').mockRejectedValueOnce(new Error('PRIVATE'));
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await worker.tick();
    expect(log.mock.calls).toEqual([[`job=${statusUrl.split('/').at(-1)} type=Error`]]);
    const { data } = await poll(statusUrl);
    expect(data.error?.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(data)).not.toContain('PRIVATE');
    expect(await count('audit_inputs')).toBe(0);
  });

  it('accepts 200 000 characters and rejects 200 001 or a blank list without a job', async () => {
    expect((await start('a'.repeat(200_001))).status).toBe(413);
    expect((await start(' \n\t ')).status).toBe(422);
    expect(await count('jobs')).toBe(0);
    const reference = 'Autor, A. (2020). ';
    expect((await start(reference + 'a'.repeat(200_000 - reference.length))).status).toBe(202);
    await worker.tick();
    expect(await count('audits')).toBe(1);
  });
});
