import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import request from 'supertest';
import { ReviewQueue } from '../../src/veritas/queue.js';
import { testServer } from './platform.js';

const body = { documentId: 'approved-source', format: 'txt' };
const url = '/api/v1/veritas/auditorias';

async function setup(text = 'Un ejemplo sin citas.') {
  const root = await mkdtemp(join(tmpdir(), 'aura-private-'));
  const source = join(root, 'original');
  await writeFile(source, text);
  const leases = new Map<string, number>();
  const documents = {
    enabled: false,
    async reserve(owner: string, id: string, job: string, deleteBy: Date) {
      if (owner !== server.ownerId || id !== body.documentId) return null;
      const content = await readFile(source);
      await writeFile(join(root, job), content, { flag: 'wx', mode: 0o600 });
      leases.set(job, deleteBy.getTime());
      return content.length;
    },
    async read(owner: string, job: string) {
      if (owner !== server.ownerId || !leases.has(job)) return null;
      return readFile(join(root, job));
    },
    async release(owner: string, job: string) {
      if (owner !== server.ownerId) throw new Error('Unexpected owner');
      await rm(join(root, job), { force: true });
      leases.delete(job);
    },
  };
  const server = await testServer({ documents, send: async () => new Response(null, { status: 503 }) });
  onTestFinished(async () => {
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  const headers = server.approve('veritas_audit', body);
  const submit = (approval = headers) =>
    request(server.app.getHttpServer()).post(url).set(approval).send(body);
  const queue = server.app.get(ReviewQueue);
  return { root, source, leases, server, queue, submit, documents };
}

it('reserves one short-lived copy per accepted job and releases only that copy on success', async () => {
  const { root, source, leases, server, queue, submit } = await setup();
  const started = Date.now();
  const first = (await submit().expect(202)).body.data.operationId;
  const deadline = leases.get(first);
  expect(deadline).toBeDefined();
  expect(deadline).toBeGreaterThan(started);
  expect(deadline).toBeLessThanOrEqual(Date.now() + 600_000);
  expect((await submit().expect(202)).body.data.operationId).toBe(first);
  expect(leases.get(first)).toBe(deadline);
  const second = (await submit(server.approve('veritas_audit', body)).expect(202)).body.data.operationId;
  await queue.run(first);
  expect((await server.db.review.findUniqueOrThrow({ where: { id: first } })).state).toBe('succeeded');
  expect((await readdir(root)).sort()).toEqual(['original', second].sort());
  await queue.run(second);
  expect(await readdir(root)).toEqual(['original']);
  expect(await readFile(source, 'utf8')).toBe('Un ejemplo sin citas.');
});

it.each(['extraction', 'timeout', 'abandoned'] as const)(
  'releases a draft after %s failure',
  async (cause) => {
    const { root, submit, queue, server } = await setup('    ');
    const id = (await submit().expect(202)).body.data.operationId;
    expect(await readdir(root)).toContain(id);
    if (cause !== 'extraction')
      await server.db.review.update({ where: { id }, data: { createdAt: new Date(Date.now() - 301000) } });
    if (cause === 'abandoned') await queue.tick();
    else await queue.run(id);
    expect((await server.db.review.findUniqueOrThrow({ where: { id } })).state).toBe('failed');
    expect(await readdir(root)).toEqual(['original']);
  },
);

it('discards a rejected copy and leaves no review or receipt when the size is invalid', async () => {
  const { root, server, submit } = await setup('');
  await submit().expect(422);
  expect(await readdir(root)).toEqual(['original']);
  const where = { ownerId: server.ownerId };
  expect(await server.db.receipt.count({ where })).toBe(0);
  expect(await server.db.review.count({ where })).toBe(0);
});

it('releases a queued copy on revocation before the worker starts', async () => {
  const { server, submit, root } = await setup();
  const id = (await submit().expect(202)).body.data.operationId;
  expect(await readdir(root)).toContain(id);
  await server.revoke(server.ownerId);
  expect(await readdir(root)).toEqual(['original']);
  expect(await server.db.review.count({ where: { ownerId: server.ownerId } })).toBe(0);
});

it('rolls back admission if access is withdrawn during a slow reservation', async () => {
  const { server, submit, documents, root } = await setup();
  const reserve = documents.reserve;
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  documents.reserve = async (...args) => {
    const size = await reserve(...args);
    started.resolve();
    await resume.promise;
    return size;
  };
  const pending = submit().then((r) => r.status);
  await started.promise;
  try {
    await server.revoke(server.ownerId);
  } finally {
    resume.resolve();
  }
  expect(await pending).toBe(403);
  expect(await readdir(root)).toEqual(['original']);
  const where = { ownerId: server.ownerId };
  expect(await server.db.receipt.count({ where })).toBe(0);
  expect(await server.db.review.count({ where })).toBe(0);
});

it('clears a copy even if storage fails after creating it but before returning the size', async () => {
  const { documents, root, submit, server } = await setup();
  const reserve = documents.reserve;
  documents.reserve = async (...args) => {
    await reserve(...args);
    throw new Error('private location');
  };
  const attempt = await submit().expect(503);
  expect(JSON.stringify(attempt.body)).not.toContain('private location');
  expect(await readdir(root)).toEqual(['original']);
  const where = { ownerId: server.ownerId };
  expect(await server.db.review.count({ where })).toBe(0);
  expect(await server.db.receipt.count({ where })).toBe(0);
});
