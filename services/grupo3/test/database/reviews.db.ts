import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import request from 'supertest';
import { contract } from '../../src/contracts.js';
import { ReviewQueue } from '../../src/veritas/queue.js';
import { testServer } from './platform.js';

const body = { documentId: 'demo', format: 'txt' };
const review = '/api/v1/veritas/auditorias';
const validProgress = contract('veritas', 'Progress');
const validJob = contract('veritas', 'Job');
const validText = contract('veritas', 'TextExport');
let server: Awaited<ReturnType<typeof testServer>>;
let queue: ReviewQueue;
let content: Buffer;
let received: Buffer;
let providerDown = false;
let interrupted = false;
const send = vi.fn(async (url: URL) => {
  if (providerDown) return new Response(null, { status: 503 });
  if (url.hostname === 'api.openalex.org' && url.pathname.startsWith('/works/https://doi.org/')) {
    return Response.json({ doi: url.pathname.slice('/works/'.length), related_works: [] });
  }
  if (url.hostname !== 'api.crossref.org') return new Response(null, { status: 503 });
  const title = url.searchParams.get('query.bibliographic');
  if (!title) return new Response(null, { status: 404 });
  const first = title === 'Memoria y práctica';
  if (interrupted && !first) return new Response(null, { status: 503 });
  const item = {
    DOI: first ? '10.5555/a' : '10.5555/b',
    title: [title],
    type: 'book',
    author: [{ given: 'Ana', family: first ? 'Pérez' : 'Díaz' }],
    published: { 'date-parts': [[first ? 2025 : 2024]] },
  };
  return Response.json({ message: { 'total-results': 1, items: [item] } });
});
beforeEach(async () => {
  send.mockClear();
  providerDown = false;
  interrupted = false;
  content = readFileSync(new URL('../fixtures/review.txt', import.meta.url));
  server = await testServer({
    documents: {
      enabled: false,
      async release() {},
      async reserve(owner, id) {
        return owner === server.ownerId && id === 'demo' ? content.length : null;
      },
      async read() {
        received = Buffer.from(content);
        return received;
      },
    },
    send,
  });
  queue = server.app.get(ReviewQueue);
});
afterEach(async () => {
  await server?.close();
});
const api = () => request(server.app.getHttpServer());
const get = (path: string, owner: string = server.ownerId) => api().get(path).set('Authorization', owner);
const submit = (input = body, headers = server.approve('veritas_audit', input)) =>
  api().post(review).set(headers).send(input);

it('persists one job through retries and reconnects, then exports the same result without extra queries', async () => {
  const headers = server.approve('veritas_audit', body);
  const first = await submit(body, headers).expect(202);
  const { statusUrl, operationId } = first.body.data;
  expect(validJob(first.body.data)).toBe(true);
  expect((await submit(body, headers).expect(202)).body.data.operationId).toBe(operationId);
  const changed = { ...body, documentId: 'different' };
  await submit(changed, server.approve('veritas_audit', changed, '', headers['Idempotency-Key'])).expect(409);
  const initial = await get(statusUrl)
    .expect(200)
    .expect('Retry-After', '5')
    .expect('Cache-Control', /no-store/);
  expect(initial.body.data.status).toBe('queued');
  const receipt = await server.db.receipt.findFirstOrThrow({ where: { ownerId: server.ownerId } });
  expect(receipt.requestId).toBe(first.body.meta.requestId);
  expect(JSON.stringify(receipt)).not.toMatch(/retención|espaciada|demo|Pérez/);
  await get(statusUrl, server.other).expect(404);
  await get(statusUrl + '/exportaciones/report').expect(409);
  const held = Promise.withResolvers<void>();
  const reader = server.documents!.read;
  const started = Promise.withResolvers<void>();
  server.documents!.read = async (...args) => {
    started.resolve();
    await held.promise;
    return reader(...args);
  };
  const running = queue.run(operationId);
  await started.promise;
  try {
    const processing = await get(statusUrl).expect(200).expect('Retry-After', '5');
    expect(processing.body.data.status).toBe('processing');
    expect(await queue.run(operationId)).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, Number(processing.headers['retry-after']) * 1000));
    expect((await get(statusUrl).expect(200)).body.data.operationId).toBe(operationId);
  } finally {
    held.resolve();
    await running;
  }
  const status = await get(statusUrl).expect(200);
  expect(validProgress(status.body.data), JSON.stringify(validProgress.errors)).toBe(true);
  expect(status.body.data.status).toBe('succeeded');
  expect(status.headers['retry-after']).toBeUndefined();
  expect(status.body.meta.completeness).toBe('complete');
  expect((await submit(body, headers).expect(202)).body.data.operationId).toBe(operationId);
  expect(await queue.run(operationId)).toBe(false);
  expect(status.body.data.findings).toHaveLength(2);
  expect(status.body.data.claims).toHaveLength(1);
  expect(received.every((b) => b === 0)).toBe(true);
  const row = await server.db.review.findUniqueOrThrow({ where: { id: operationId } });
  expect(row.documentId).toBeNull();
  expect(Math.abs(row.expiresAt.getTime() - Date.now() - 7 * 86400000)).toBeLessThan(5000);
  expect(await server.db.review.count({ where: { ownerId: server.ownerId } })).toBe(1);
  expect(JSON.stringify(send.mock.calls)).not.toMatch(/retención|espaciada|demo|Pérez/);
  const requests = send.mock.calls.length;
  for (const style of ['report', 'apa7', 'ieee']) {
    const path = statusUrl + '/exportaciones/' + style;
    await get(path, server.other).expect(404);
    const result = (await get(path).expect(200)).body;
    expect(validText(result.data)).toBe(true);
    expect(result.data.content).toContain('Pérez');
  }
  expect(send.mock.calls).toHaveLength(requests);
  await get(statusUrl + '/exportaciones/pdf').expect(400);
  await server.revoke(server.ownerId);
  expect(await server.db.receipt.count({ where: { ownerId: server.ownerId } })).toBe(0);
  expect(await server.db.review.count({ where: { ownerId: server.ownerId } })).toBe(0);
  await get(statusUrl).expect(403);
  await get(statusUrl + '/exportaciones/report').expect(403);
  await submit(body, headers).expect(403);
});

it('rejects an unsupported format, a foreign file, excessive size, and a write without confirmation', async () => {
  await submit({ ...body, format: 'exe' }).expect(422);
  await submit({ ...body, documentId: 'private' }).expect(403);
  await api().post(review).set('Authorization', server.ownerId).send(body).expect(400);
  content = Buffer.alloc(10 * 1024 * 1024 + 1);
  await submit().expect(422);
  expect(await server.db.review.count({ where: { ownerId: server.ownerId } })).toBe(0);
});

it('handles no citations and refuses access to expired results', async () => {
  content = Buffer.from('Una frase del ensayo sin citas.');
  const { operationId, statusUrl } = (await submit().expect(202)).body.data;
  await queue.run(operationId);
  const response = (await get(statusUrl).expect(200)).body;
  expect(response.data.status).toBe('succeeded');
  expect(response.data.findings).toEqual([]);
  expect(response.meta.warnings.length).toBeGreaterThan(0);
  expect((await get(statusUrl + '/exportaciones/ieee').expect(200)).body.data.content).toBe('');
  expect(send).not.toHaveBeenCalled();
  await server.db.review.update({ where: { id: operationId }, data: { expiresAt: new Date(0) } });
  await get(statusUrl).expect(404);
  await get(statusUrl + '/exportaciones/ieee').expect(404);
});

it.each(['timeout', 'unavailable', 'too many citations'])(
  'records a terminal failure for %s without retaining the original',
  async (reason) => {
    providerDown = reason === 'unavailable';
    if (reason === 'too many citations')
      content = Buffer.from(
        'Idea.\nReferencias\n' + Array.from({ length: 101 }, (_, n) => '[' + n + '] Obra ' + n).join('\n'),
      );
    const { operationId, statusUrl } = (await submit().expect(202)).body.data;
    if (reason === 'timeout')
      await server.db.review.update({
        where: { id: operationId },
        data: { createdAt: new Date(Date.now() - 301_000) },
      });
    await queue.run(operationId);
    const result = (await get(statusUrl).expect(200)).body.data;
    expect(validProgress(result), JSON.stringify(validProgress.errors)).toBe(true);
    expect(result.status).toBe('failed');
    expect(result.error.status).toBe(reason === 'too many citations' ? 422 : 503);
    expect((await server.db.review.findUniqueOrThrow({ where: { id: operationId } })).documentId).toBeNull();
    await get(statusUrl + '/exportaciones/report').expect(409);
    if (reason !== 'timeout') expect(received.every((b) => b === 0)).toBe(true);
  },
);

it('records partial coverage when a lookup is lost and keeps available entries', async () => {
  interrupted = true;
  const { operationId, statusUrl } = (await submit().expect(202)).body.data;
  await queue.run(operationId);
  const response = (await get(statusUrl).expect(200)).body;
  expect(response.data.status).toBe('succeeded');
  expect(response.meta.completeness).toBe('partial');
  const exported = (await get(statusUrl + '/exportaciones/apa7').expect(200)).body;
  expect(exported.data.content).toContain('Pérez');
  expect(exported.data.content).not.toContain('Díaz');
  expect(exported.meta.warnings.join(' ')).toContain('omitidas');
});

it('recovers a queued audit from storage and times out abandoned work on restart', async () => {
  const pending = (await submit().expect(202)).body.data;
  const stale = (await submit().expect(202)).body.data;
  await server.db.review.update({
    where: { id: stale.operationId },
    data: { state: 'processing', createdAt: new Date(Date.now() - 301_000) },
  });
  await queue.tick();
  const failure = (await get(stale.statusUrl).expect(200)).body.data;
  expect(failure).toMatchObject({ status: 'failed', error: { code: 'REVIEW_TIMEOUT', status: 503 } });
  expect((await get(pending.statusUrl).expect(200)).body.data.status).toBe('succeeded');
  expect(await queue.run(stale.operationId)).toBe(false);
});

it('rechecks access before dereferencing a file and never leaks the adapter error', async () => {
  const { operationId, statusUrl } = (await submit().expect(202)).body.data;
  server.documents!.read = async () => null;
  await queue.run(operationId);
  const result = (await get(statusUrl).expect(200)).body.data;
  expect(result).toMatchObject({ status: 'failed', error: { status: 403 } });
  expect(JSON.stringify(result)).not.toContain('demo');
  expect(send).not.toHaveBeenCalled();
});

it('cancels retrieval at the remaining deadline and discards a late document', async () => {
  const { operationId, statusUrl } = (await submit().expect(202)).body.data;
  const late = Promise.withResolvers<Buffer>();
  const started = Promise.withResolvers<AbortSignal>();
  server.documents!.read = async (_owner, _id, signal) => {
    started.resolve(signal);
    return late.promise;
  };
  await server.db.review.update({
    where: { id: operationId },
    data: { createdAt: new Date(Date.now() - 299_400) },
  });
  const task = queue.run(operationId);
  const signal = await started.promise;
  await task;
  expect(signal.aborted).toBe(true);
  late.resolve(content);
  const failure = (await get(statusUrl).expect(200)).body.data;
  expect(failure).toMatchObject({ status: 'failed', error: { code: 'REVIEW_TIMEOUT' } });
  expect(content.every((value) => value === 0)).toBe(true);
  expect(send).not.toHaveBeenCalled();
});

it('does not query metadata or recreate results if access is revoked during retrieval', async () => {
  const { operationId } = (await submit().expect(202)).body.data;
  const late = Promise.withResolvers<Buffer>(),
    started = Promise.withResolvers<void>();
  server.documents!.read = async () => {
    started.resolve();
    return late.promise;
  };
  const task = queue.run(operationId);
  await started.promise;
  await server.revoke(server.ownerId);
  await task;
  // The adapter ignores cancellation and returns a copy after the job has stopped.
  late.resolve(content);
  await vi.waitFor(() => expect(content.every((value) => value === 0)).toBe(true));
  expect(send).not.toHaveBeenCalled();
  expect(await server.db.review.count({ where: { id: operationId } })).toBe(0);
});

it('blocks a cancelled review and checks the session again on status and downloads', async () => {
  const grant = server.approve('veritas_audit', body);
  server.cancel(grant);
  await submit(body, grant).expect(403);
  const where = { ownerId: server.ownerId };
  expect(await server.db.review.count({ where })).toBe(0);
  expect(await server.db.receipt.count({ where })).toBe(0);
  expect(send).not.toHaveBeenCalled();
  const { operationId, statusUrl } = (await submit().expect(202)).body.data;
  expect(await queue.run(operationId)).toBe(true);
  for (const path of [
    statusUrl,
    ...['report', 'apa7', 'ieee'].map((style) => statusUrl + '/exportaciones/' + style),
  ]) {
    await get(path, server.expired).expect(401);
    await get(path, server.other).expect(404);
    await get(path).expect(200);
  }
  expect(await server.db.review.count({ where })).toBe(1);
  expect(await server.db.receipt.count({ where })).toBe(1);
});
