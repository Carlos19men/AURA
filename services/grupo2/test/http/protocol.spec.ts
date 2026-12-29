import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from '../../src/shared/cursor.js';
import { CALLS_PER_WINDOW } from '../../src/shared/rate-limiter.js';
import { type App, contractError, NOW, signToken, startApp, tokenFor, validBody } from './harness.js';

const LIST = 'refcheck_listar_auditorias';
const START = 'refcheck_iniciar_auditoria';
const seconds = NOW.getTime() / 1000;

describe('HTTP protocol', () => {
  let app: App;
  beforeEach(async () => {
    app = await startApp();
  });
  afterEach(() => app.close());

  const claims = { aud: 'g2.refcheck', scope: 'refcheck:read' };
  it.each<[string, string]>([
    ['another key', signToken(claims, { secret: 'x'.repeat(40) })],
    ['alg none', signToken(claims, { header: { alg: 'none' } })],
    ['another algorithm', signToken(claims, { header: { alg: 'HS512' } })],
    ['another type', signToken(claims, { header: { typ: 'at+jwt' } })],
    ['critical extensions', signToken(claims, { header: { crit: ['x'] } })],
    ['another issuer', signToken({ ...claims, iss: 'someone' })],
    ['another caller', signToken({ ...claims, azp: 'someone' })],
    ['several audiences', signToken({ ...claims, aud: ['g2.refcheck', 'g1.syncnotes'] })],
    ['no subject', signToken({ ...claims, sub: undefined })],
    ['no expiry', signToken({ ...claims, exp: undefined })],
    ['an unknown role', signToken({ ...claims, role: 'ROOT' })],
    ['an expired date', signToken({ ...claims, iat: seconds - 200, nbf: seconds - 200, exp: seconds - 5 })],
    ['a future date', signToken({ ...claims, nbf: seconds + 60 })],
    ['an excessive lifetime', signToken({ ...claims, exp: seconds + 301 })],
    ['no signature', signToken(claims).replace(/[^.]+$/, '')],
    ['the shape of a local G1 double', 'local-student-001'],
  ])('rejects a token with %s', async (_, token) => {
    const reply = await app.call(LIST, { authorization: `Bearer ${token}` });
    expect([reply.status, reply.headers.get('www-authenticate')]).toEqual([401, 'Bearer']);
  });

  it('rejects claims changed after signing', async () => {
    const [header, , signature] = signToken(claims).split('.');
    const forged = Buffer.from(JSON.stringify({ ...claims, sub: 'student-b' })).toString('base64url');
    expect((await app.call(LIST, { authorization: `Bearer ${header}.${forged}.${signature}` })).status).toBe(401);
  });

  it('ignores identity headers chosen by the client', async () => {
    expect((await app.call(LIST, { 'x-owner-id': 'student-b', 'x-scopes': 'refcheck:read' })).status).toBe(401);
  });

  it('keeps a safe request id and replaces an unsafe one', async () => {
    const authorization = `Bearer ${tokenFor(LIST)}`;
    const kept = await app.call(LIST, { authorization, 'x-request-id': 'req-01' });
    expect([kept.body.meta?.requestId, kept.headers.get('x-request-id')]).toEqual(['req-01', 'req-01']);
    const replaced = await app.call(LIST, { 'x-request-id': '<script>' });
    expect(replaced.body.requestId).toMatch(/^[\w-]{36}$/);
  });

  it('limits calls per student and says when to retry', async () => {
    const authorization = `Bearer ${tokenFor(LIST)}`;
    for (let call = 0; call < CALLS_PER_WINDOW; call += 1) await app.call(LIST, { authorization });
    const limited = await app.call(LIST, { authorization });
    expect([limited.status, limited.body.code, limited.headers.get('retry-after')]).toEqual([429, 'RATE_LIMITED', '60']);
    expect(contractError(LIST, 429, limited.body)).toBeNull();
    expect((await app.call(LIST, { authorization: `Bearer ${tokenFor(LIST, { sub: 'student-b' })}` })).status).toBe(200);
    app.clock.now = new Date(NOW.getTime() + 60_000);
    expect((await app.call(LIST, { authorization })).status).toBe(200);
  });

  it.each(['limit=0', 'limit=51', 'limit=abc', 'relation=everyone', 'limit=1&limit=2'])('rejects ?%s and names the field', async (query) => {
    const reply = await app.call(LIST, { authorization: `Bearer ${tokenFor(LIST)}` }, { url: `/api/v1/refcheck/auditorias?${query}` });
    expect(reply.status).toBe(422);
    expect(reply.body.errors?.[0]?.path).toBe(`/${query.split('=')[0]}`);
  });

  const start = (body: unknown) => app.call(START, { authorization: `Bearer ${tokenFor(START)}`, 'idempotency-key': 'k' }, { body });
  const pasted = (text: string) => ({ ...(validBody(START) as object), source: { kind: 'pasted_references', text } });

  it.each(['\\u00e1', '\\ud83d\\ude00'])('accepts the longest pasted text when every character is escaped as %s', async (escaped) => {
    const body = JSON.stringify(pasted('@')).replace('@', escaped.repeat(200_000));
    expect((await start(body)).status).toBe(202);
  });

  it.each(['\u0000', '\ud83d'])('rejects text that PostgreSQL cannot store before a database write: %j', async (character) => {
    const reply = await start(pasted(`before${character}after`));
    expect(reply.status).toBe(422);
    expect(app.world.effects).toEqual([]);
  });

  it('answers 413 to pasted text over the contract limit, and 422 to any other long field', async () => {
    const long = await start(pasted('a'.repeat(200_001)));
    expect([long.status, long.body.code]).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    expect(contractError(START, 413, long.body)).toBeNull();
    const label = await start({ ...pasted('a'), label: 'a'.repeat(201) });
    expect([label.status, label.body.errors?.[0]?.path]).toEqual([422, '/label']);
    expect((await start(pasted(''))).status).toBe(422);
    expect(app.world.effects).toEqual([]);
  });

  it('rejects an oversized body and malformed JSON', async () => {
    const oversized = await start(pasted('a'.repeat(2_600_000)));
    expect([oversized.status, oversized.body.code]).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    const malformed = await start('{"secret-value"');
    expect(malformed.status).toBe(422);
    expect(JSON.stringify(malformed.body)).not.toContain('secret-value');
  });
});

describe('request bodies the parser cannot accept', () => {
  let app: App;
  beforeEach(async () => {
    app = await startApp();
  });
  afterEach(() => app.close());

  it.each<Record<string, string>>([{ 'content-type': 'application/json; charset=iso-8859-1' }, { 'content-encoding': 'bogus' }])(
    'are a permanent client error with %j, also without credentials',
    async (headers) => {
      for (const credentials of [{}, app.validHeaders(START)]) {
        const reply = await app.call(START, { ...credentials, ...headers });
        expect([reply.status, reply.body.code]).toEqual([422, 'INVALID_OR_INSUFFICIENT_INPUT']);
        expect(reply.headers.get('x-request-id')).toBe(reply.body.requestId);
      }
    },
  );

  it('do not include forms', async () => {
    const id = 'boomerang_iniciar_ronda';
    const headers = { ...app.validHeaders(id), 'content-type': 'application/x-www-form-urlencoded', 'x-confirmation-id': app.confirm(id, { body: { note: 'hola' } }) };
    expect((await app.call(id, headers, { body: 'note=hola' })).status).toBe(422);
    expect(app.world.effects).toEqual([]);
  });

  it('do not include numbers outside the JSON range', async () => {
    const id = 'refcheck_resolver_referencia';
    const body = JSON.stringify({ ...(validBody(id) as object), expectedVersion: 0 }).replace('"expectedVersion":0', '"expectedVersion":1e400');
    const inBody = await app.call(id, app.validHeaders(id), { body });
    expect([inBody.status, inBody.body.errors?.[0]?.path]).toEqual([422, '/expectedVersion']);
    const remove = 'refcheck_eliminar_auditoria';
    const url = '/api/v1/refcheck/auditorias/example-01?expectedVersion=1e400';
    expect((await app.call(remove, app.validHeaders(remove), { url })).status).toBe(422);
  });
});

describe('cursors', () => {
  const listing = { operationId: LIST, subject: 'student-a', filters: { relation: 'owned' } };

  it('continue the listing that created them', () => {
    expect(decodeCursor(listing, encodeCursor(listing, 'audit-20'))).toBe('audit-20');
  });

  it.each([
    ['another actor', encodeCursor({ ...listing, subject: 'student-b' }, 'audit-20')],
    ['other filters', encodeCursor({ ...listing, filters: { relation: 'shared_with_me' } }, 'audit-20')],
    ['free text', 'audit-20'],
  ])('are rejected when they come from %s', (_, cursor) => {
    expect(() => decodeCursor(listing, cursor)).toThrow('INVALID_OR_INSUFFICIENT_INPUT');
  });
});
