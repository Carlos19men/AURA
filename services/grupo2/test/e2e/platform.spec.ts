import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { policyOf } from '../../src/shared/operations.js';
import { type App, contractError, OPERATION_IDS, signToken, specOf, startApp, tokenFor } from '../http/harness.js';

// INT-04 preflight. Exercise the real guards with synthetic identities, without a platform or broker.
const secret = randomUUID();
const issuer = 'aura.chat-api';
let app: App;
let local: App;
beforeAll(async () => {
  local = await startApp({ doubles: false, limited: false });
  app = await startApp({
    doubles: false, limited: false,
    env: {
      GRUPO2_MODE: 'integrated', AURA_DELEGATED_TOKEN_SECRET: secret,
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:1/example?connect_timeout=1',
    },
  });
});
afterAll(async () => { await Promise.all([app?.close(), local?.close()]); });

it('keeps internal routes out of the contract candidates for chat tools', () => {
  for (const id of OPERATION_IDS) {
    const internal = /:(admin|coordination)$/.test(policyOf(id).permission)
      || id.endsWith('_eliminar_datos') || id.endsWith('_consultar_operacion') || id === 'boomerang_consultar_ronda';
    expect(specOf(id)['x-agent'], id).toMatchObject({ exposed: !internal });
  }
});

it.each(OPERATION_IDS)('%s isolates the delegated audience and correlates rejected requests', async id => {
  const { service, permission } = policyOf(id);
  const other = service === 'g2.boomerang' ? 'g2.refcheck' : 'g2.boomerang';
  const delegated = (aud: string, scope: string, role = 'ADMIN') =>
    signToken({ iss: issuer, azp: issuer, aud, scope, role }, { secret });
  const check = async (token: string, status: number, code: string) => {
    const requestId = randomUUID();
    const reply = await app.call(id, { authorization: `Bearer ${token}`, 'x-request-id': requestId });
    expect(reply.status).toBe(status);
    expect(reply.headers.get('x-request-id')).toBe(requestId);
    expect(reply.body).toMatchObject({ code, requestId });
    if (String(status) in specOf(id).responses) expect(contractError(id, status, reply.body)).toBeNull();
  };
  // The HTTP matrix owns the inventory. Both modes must expose exactly the same controllers.
  const route = await local.call(id);
  if (route.status === 404) {
    await check(tokenFor(id), 404, 'RESOURCE_NOT_FOUND');
    return;
  }
  expect(route.status).toBe(401);
  await check(tokenFor(id), 401, 'AUTHENTICATION_REQUIRED');
  for (const audience of ['g1.syncnotes', 'g1.syncacademia', other]) {
    await check(delegated(audience, permission), 401, 'AUTHENTICATION_REQUIRED');
  }
  await check(delegated(service, ''), 403, 'ACCESS_DENIED');
  if (/:(admin|coordination)$/.test(permission)) await check(delegated(service, permission, 'USER'), 403, 'ACCESS_DENIED');
  if (policyOf(id).method !== 'GET') {
    await check(delegated(service, permission), 422, 'INVALID_OR_INSUFFICIENT_INPUT');
  }
});
