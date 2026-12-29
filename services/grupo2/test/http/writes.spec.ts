import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type App, NOW, signToken, startApp, tokenFor, validBody } from './harness.js';

const START = 'refcheck_iniciar_auditoria';
const SHARE = 'refcheck_compartir_reporte';

describe('writes', () => {
  let app: App;
  beforeEach(async () => {
    app = await startApp();
  });
  afterEach(() => app.close());

  it('repeats the result without repeating the effect, also with reordered keys', async () => {
    const headers = app.validHeaders(SHARE);
    const first = await app.call(SHARE, headers);
    const reordered = Object.fromEntries(Object.entries(validBody(SHARE) as object).reverse());
    const second = await app.call(SHARE, headers, { body: reordered });
    expect(first.status).toBe(201);
    expect([second.status, second.body.data]).toEqual([first.status, first.body.data]);
    expect(app.world.effects).toEqual([SHARE]);
  });

  it('rejects the same key with different content', async () => {
    const headers = app.validHeaders(START);
    await app.call(START, headers);
    const reply = await app.call(START, headers, { body: { ...(validBody(START) as object), label: 'otro' } });
    expect([reply.status, reply.body.code]).toEqual([409, 'VERSION_OR_IDEMPOTENCY_CONFLICT']);
    expect(app.world.effects).toEqual([START]);
  });

  it('keeps receipts apart by actor', async () => {
    const headers = app.validHeaders(START);
    await app.call(START, headers);
    await app.call(START, { ...headers, authorization: `Bearer ${tokenFor(START, { sub: 'student-b' })}` });
    expect(app.world.effects).toEqual([START, START]);
  });

  it('forgets a receipt after 24 hours', async () => {
    const key = { 'idempotency-key': 'same-key' };
    const callAt = (time: number) => {
      app.clock.now = new Date(time);
      const iat = time / 1000;
      return app.call(START, { ...key, authorization: `Bearer ${tokenFor(START, { iat, nbf: iat, exp: iat + 120 })}` });
    };
    const day = 24 * 60 * 60 * 1000;
    await callAt(NOW.getTime());
    await callAt(NOW.getTime() + day - 1000);
    expect(app.world.effects).toHaveLength(1);
    await callAt(NOW.getTime() + day);
    expect(app.world.effects).toHaveLength(2);
  });

  it('does not return a stored result after access is revoked', async () => {
    const headers = app.validHeaders(SHARE);
    await app.call(SHARE, headers);
    app.world.visible = false;
    const reply = await app.call(SHARE, headers);
    expect(reply.status).toBe(404);
    expect(reply.body).not.toHaveProperty('data');
  });

  it('runs simultaneous duplicates once', async () => {
    app.world.delayMs = 50;
    const headers = app.validHeaders(SHARE);
    const replies = await Promise.all(Array.from({ length: 10 }, () => app.call(SHARE, headers)));
    expect(new Set(replies.map((reply) => reply.status))).toEqual(new Set([201]));
    expect(app.world.effects).toEqual([SHARE]);
  });

  it('spends a confirmation once when different keys race for it', async () => {
    app.world.delayMs = 50;
    const headers = app.validHeaders(SHARE);
    const replies = await Promise.all(Array.from({ length: 10 }, () => app.call(SHARE, { ...headers, 'idempotency-key': randomUUID() })));
    expect(replies.map((reply) => reply.status).toSorted((a, b) => a - b)).toEqual([201, ...Array<number>(9).fill(403)]);
    expect(app.world.effects).toEqual([SHARE]);
  });

  it('keeps the confirmation usable when the change fails, and hides the cause', async () => {
    const headers = app.validHeaders(SHARE);
    app.world.failNext = true;
    const failed = await app.call(SHARE, headers);
    expect([failed.status, failed.body.code]).toEqual([500, 'INTERNAL_ERROR']);
    expect(JSON.stringify(failed.body)).not.toContain('private detail');
    expect((await app.call(SHARE, headers)).status).toBe(201);
    expect(app.world.effects).toEqual([SHARE]);
  });

  it.each([
    ['another student', { subject: 'student-b' }],
    ['another operation', { operationId: 'refcheck_eliminar_datos' as const }],
    ['other parameters', { body: { changed: true } }],
    ['an expired moment', { expiresAt: NOW }],
  ])('rejects a confirmation granted for %s', async (_, overrides) => {
    const reply = await app.call(SHARE, { ...app.validHeaders(SHARE), 'x-confirmation-id': app.confirm(SHARE, overrides) });
    expect([reply.status, app.world.effects]).toEqual([403, []]);
  });

  it('rejects a confirmation granted for another version', async () => {
    const id = 'refcheck_eliminar_auditoria';
    const reply = await app.call(id, app.validHeaders(id), { url: '/api/v1/refcheck/auditorias/example-01?expectedVersion=2' });
    expect([reply.status, app.world.effects]).toEqual([403, []]);
  });
});

describe('writes in integrated mode', () => {
  it('fail closed when the database is unreachable', async () => {
    const secret = 'synthetic-integrated-test-key-0001';
    const app = await startApp({
      env: { GRUPO2_MODE: 'integrated', DATABASE_URL: 'postgresql://user:pass@127.0.0.1:1/example?connect_timeout=1', AURA_DELEGATED_TOKEN_SECRET: secret },
    });
    try {
      const claims = { aud: 'g2.refcheck', scope: 'refcheck:write', iss: 'aura.chat-api', azp: 'aura.chat-api' };
      const send = (token: string) => app.call(START, { authorization: `Bearer ${token}`, 'idempotency-key': 'k' });
      const reply = await send(signToken(claims, { secret }));
      expect([reply.status, reply.headers.get('retry-after')]).toEqual([503, '60']);
      expect((await send(tokenFor(START))).status).toBe(401);
      expect(app.world.effects).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
