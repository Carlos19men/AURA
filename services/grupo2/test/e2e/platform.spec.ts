import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { type OperationId, policyOf } from '../../src/shared/operations.js';
import { type App, contractError, OPERATION_IDS, signToken, specOf, startApp, tokenFor } from '../http/harness.js';

// INT-04 preflight. Exercise the real guards with synthetic identities, without a platform or broker.
const secret = randomUUID();
const issuer = 'aura.chat-api';
const pending = new Set<OperationId>([
  'boomerang_consultar_mapa_demanda', 'boomerang_eliminar_datos',
  'refcheck_compartir_reporte', 'refcheck_revocar_comparticion', 'refcheck_eliminar_auditoria', 'refcheck_eliminar_datos',
]);
let app: App;
beforeAll(async () => {
  app = await startApp({
    doubles: false, limited: false,
    env: {
      GRUPO2_MODE: 'integrated', AURA_DELEGATED_TOKEN_SECRET: secret,
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:1/example?connect_timeout=1',
    },
  });
});
afterAll(() => app.close());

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
  if (pending.has(id)) {
    // Detect a newly implemented controller so it enters the full matrix on the next change.
    await check(tokenFor(id), 404, 'RESOURCE_NOT_FOUND');
    return;
  }
  await check(tokenFor(id), 401, 'AUTHENTICATION_REQUIRED');
  for (const audience of ['g1.syncnotes', other]) {
    await check(delegated(audience, permission), 401, 'AUTHENTICATION_REQUIRED');
  }
  await check(delegated(service, ''), 403, 'ACCESS_DENIED');
  if (permission.endsWith(':admin')) await check(delegated(service, permission, 'USER'), 403, 'ACCESS_DENIED');
});
