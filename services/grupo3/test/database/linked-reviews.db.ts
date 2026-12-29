import { expect, it, onTestFinished } from 'vitest';
import request from 'supertest';
import { contract } from '../../src/contracts.js';
import { ReviewQueue } from '../../src/veritas/queue.js';
import { refCheckReader } from '../../src/veritas/refcheck.js';
import { verifiedAudit } from '../fixtures/refcheck.js';
import { testServer } from './platform.js';

const input = { documentId: 'selected-draft', format: 'txt' };
const validProgress = contract('veritas', 'Progress');
const route = '/api/v1/veritas/auditorias';

async function setup(options: { noCitations?: boolean } = {}) {
  const { header, page, doi, operation } = verifiedAudit();
  const { auditId, version } = header.data;
  const selection = { auditId, version };
  const controller = new AbortController();
  const grant = {
    ...selection,
    operationId: operation.data.operationId,
    ownerId: '',
    draftId: input.documentId,
    scope: 'refcheck:read' as const,
    purpose: 'veritas' as const,
    expiresAt: Date.now() + 60_000,
    signal: controller.signal,
  };
  const draft = options.noCitations
    ? 'Sin citas.'
    : 'Un ejemplo privado [1].\nReferencias\n[1] Study ' + doi + '\n[2] Another 10.5555/unverified';
  const calls: string[] = [];
  const lookups: string[] = [];
  const state = { status: 200, unavailable: false, beforeLookup: () => {} };
  const reader = refCheckReader(
    async (owner, document, scope) =>
      owner === header.data.ownerId && document === input.documentId && scope === 'refcheck:read'
        ? grant
        : null,
    async (path) => {
      calls.push(path);
      if (state.status !== 200) return new Response(null, { status: state.status });
      if (path.includes('/operaciones/')) return Response.json(operation);
      return Response.json(path.includes('/referencias?') ? page : header);
    },
  );
  const server = await testServer({
    refCheckRead: true,
    refCheck: {
      forStudent(owner) {
        if (state.unavailable) throw new Error('private failure');
        return owner === header.data.ownerId ? reader : null;
      },
    },
    documents: {
      enabled: false,
      async release() {},
      async reserve() {
        return Buffer.byteLength(draft);
      },
      async read() {
        return Buffer.from(draft);
      },
    },
    async send(url) {
      lookups.push(url.href);
      state.beforeLookup();
      if (url.hostname === 'api.openalex.org') return Response.json({ doi, related_works: [] });
      return Response.json({
        message: {
          DOI: url.pathname.slice(7),
          title: ['Study'],
          type: 'journal-article',
          'updated-by': [{ type: 'retraction' }],
          author: [{ given: 'Ana', family: 'Díaz' }],
          published: { 'date-parts': [[2024]] },
        },
      });
    },
  });
  onTestFinished(server.close);
  grant.ownerId = header.data.ownerId = server.ownerId;
  operation.data.expiresAt = new Date(Date.now() + 60_000).toISOString();
  header.data.expiresAt = new Date(Date.now() + 60_000).toISOString();
  const queue = server.app.get(ReviewQueue);
  const api = () => request(server.app.getHttpServer());
  const get = (path: string) => api().get(path).set('Authorization', server.ownerId);
  const headers = server.approve('veritas_audit', input, '', undefined, selection);
  const submit = (approval = headers) => api().post(route).set(approval).send(input);
  const accepted = (await submit().expect(202)).body.data;
  const run = async () => {
    await queue.run(accepted.operationId);
    const result = (await get(accepted.statusUrl).expect(200)).body;
    expect(validProgress(result.data), JSON.stringify(validProgress.errors)).toBe(true);
    return result;
  };
  return {
    server,
    queue,
    run,
    get,
    submit,
    accepted,
    controller,
    header,
    grant,
    calls,
    lookups,
    doi,
    state,
    headers,
    reader,
  };
}

it('resumes only the confirmed RefCheck revision, then serves a private partial review without another read', async () => {
  const { server, run, get, submit, accepted, header, calls, lookups, doi } = await setup();
  const { operationId, statusUrl } = accepted;
  const { auditId } = header.data;
  const result = await run();
  expect(result.data.status).toBe('succeeded');
  expect(result.data.findings).toMatchObject([{ citation: 'Study ' + doi, notice: 'retracted' }]);
  expect(result.meta.missingFields).toContain('citations');
  expect(result.meta.warnings.join(' ')).toContain('Respaldo sin determinar');
  const audit = '/api/v1/refcheck/auditorias/' + auditId;
  expect(calls).toEqual([
    '/api/v1/refcheck/operaciones/op-example-01',
    audit,
    audit + '/referencias?limit=50',
    audit,
    audit,
  ]);
  expect(lookups.map((url) => new URL(url).hostname)).toEqual(['api.crossref.org', 'api.openalex.org']);
  expect(lookups.every((url) => url.includes(doi))).toBe(true);
  const count = calls.length + lookups.length;
  expect((await submit().expect(202)).body.data.operationId).toBe(operationId);
  const report = (await get(statusUrl + '/exportaciones/report').expect(200)).body.data.content;
  expect(report).toContain('Retiro');
  expect(report).not.toContain('unverified');
  expect(calls.length + lookups.length).toBe(count);
  const row = await server.db.review.findUniqueOrThrow({ where: { id: operationId } });
  expect(row).toMatchObject({ documentId: null, refCheckStamp: null });
  expect(JSON.stringify([row, report, result])).not.toContain(auditId);
});

it('does not accept a linked job on a server without a RefCheck adapter', async () => {
  const server = await testServer({
    refCheckRead: true,
    documents: {
      enabled: false,
      async release() {},
      async reserve() {
        return 50;
      },
      async read() {
        return null;
      },
    },
    send: async () => new Response(null, { status: 503 }),
  });
  onTestFinished(server.close);
  const approval = server.approve('veritas_audit', input, '', undefined, { auditId: 'selected', version: 1 });
  await request(server.app.getHttpServer())
    .post(route)
    .set(approval)
    .send(input)
    .expect(503)
    .expect(({ body }) => expect(body.code).toBe('CONFIRM_INDEPENDENT_REVIEW'));
  const where = { ownerId: server.ownerId };
  expect(await server.db.receipt.count({ where })).toBe(0);
  expect(await server.db.review.count({ where })).toBe(0);
});

it.each([
  'different audit',
  'new version',
  'withdrawn',
  'expired',
  'offline',
  'no adapter response',
] as const)('stops a linked review on %s without silently starting an independent search', async (reason) => {
  const { server, accepted, run, submit, queue, get, calls, lookups, grant, controller, state, headers } =
    await setup();
  if (reason === 'different audit') grant.auditId = 'other';
  if (reason === 'new version') grant.version++;
  if (reason === 'withdrawn') controller.abort();
  if (reason === 'expired') grant.expiresAt = Date.now() - 1;
  if (reason === 'offline') state.status = 503;
  if (reason === 'no adapter response') state.unavailable = true;
  const result = await run();
  expect(result.data).toMatchObject({ status: 'failed', error: { code: 'CONFIRM_INDEPENDENT_REVIEW' } });
  expect(JSON.stringify(result)).not.toContain('private failure');
  expect(calls.length).toBe(reason === 'offline' ? 1 : 0);
  expect(lookups).toEqual([]);
  expect(await server.db.review.findUniqueOrThrow({ where: { id: accepted.operationId } })).toMatchObject({
    documentId: null,
    refCheckStamp: null,
  });
  await get(accepted.statusUrl + '/exportaciones/report').expect(409);
  await submit(server.approve('veritas_audit', input, '', headers['Idempotency-Key'])).expect(409);
  const retry = (await submit(server.approve('veritas_audit', input)).expect(202)).body.data;
  expect(retry.operationId).not.toBe(accepted.operationId);
  await queue.run(retry.operationId);
  expect((await get(retry.statusUrl).expect(200)).body.data.findings).toHaveLength(2);
});

it('rejects a result if G2 changes its version during metadata lookup', async () => {
  const { header, state, run, get, accepted } = await setup();
  state.beforeLookup = () => {
    header.data.version++;
  };
  const result = await run();
  expect(result.data).toMatchObject({
    status: 'failed',
    error: { status: 409, code: 'CONFIRM_INDEPENDENT_REVIEW' },
  });
  await get(accepted.statusUrl + '/exportaciones/apa7').expect(409);
});

it('finishes a citation-free draft without disclosing anything to either provider', async () => {
  const { run, calls, lookups } = await setup({ noCitations: true });
  const result = await run();
  expect(result.data).toMatchObject({ status: 'succeeded', findings: [] });
  expect(result.meta.warnings.join(' ')).toContain('No se detectaron citas');
  expect([...calls, ...lookups]).toEqual([]);
});

it('cancels a pending RefCheck request on platform revocation and never recreates the review', async () => {
  const { reader, queue, server, accepted, lookups } = await setup();
  const started = Promise.withResolvers<AbortSignal>();
  reader.audit = async (_, signal) => {
    started.resolve(signal);
    return new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
    );
  };
  const running = queue.run(accepted.operationId);
  const signal = await started.promise;
  await server.revoke(server.ownerId);
  await running;
  expect(signal.aborted).toBe(true);
  expect(lookups).toEqual([]);
  expect(await server.db.review.count({ where: { ownerId: server.ownerId } })).toBe(0);
});

it('clears the selection when an abandoned job expires before a worker claims it', async () => {
  const { queue, server, accepted, lookups, calls } = await setup();
  const where = { id: accepted.operationId };
  await server.db.review.update({ where, data: { createdAt: new Date(Date.now() - 301000) } });
  await queue.tick();
  expect(await server.db.review.findUniqueOrThrow({ where })).toMatchObject({
    state: 'failed',
    documentId: null,
    refCheckStamp: null,
    result: { code: 'REVIEW_TIMEOUT' },
  });
  expect([...calls, ...lookups]).toEqual([]);
});

it('never saves a report if the central consent is revoked without a local notification', async () => {
  const { reader, state, run, server, accepted } = await setup();
  state.beforeLookup = () => {
    reader.authorize = async () => null;
  };
  const result = await run();
  expect(result.data).toMatchObject({
    status: 'failed',
    error: { status: 403, code: 'CONFIRM_INDEPENDENT_REVIEW' },
  });
  const row = await server.db.review.findUniqueOrThrow({ where: { id: accepted.operationId } });
  expect(row.result).not.toHaveProperty('findings');
});
