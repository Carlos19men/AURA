import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isWrite, OPERATIONS, type OperationId, policyOf } from '../../src/shared/operations.js';
import { type App, contractError, DOCUMENTS, OPERATION_IDS, specOf, startApp, tokenFor, validUrl } from './harness.js';

/** Single inventory of domain controllers. Polling is checked separately below. */
const IMPLEMENTED = new Set<OperationId>([
  'boomerang_consultar_perfil', 'boomerang_actualizar_perfil', 'boomerang_consultar_catalogo_temas', 'boomerang_mantener_tema',
  'boomerang_consultar_disponibilidad',
  'boomerang_listar_rondas', 'boomerang_consultar_ronda', 'boomerang_iniciar_ronda',
  'boomerang_listar_intercambios', 'boomerang_consultar_intercambio',
  'boomerang_responder_intercambio', 'boomerang_cancelar_intercambio',
  'boomerang_valorar_sesion', 'boomerang_consultar_balance', 'boomerang_consultar_puntos', 'boomerang_listar_movimientos_puntos',
  'refcheck_iniciar_auditoria', 'refcheck_consultar_cruce_citas', 'refcheck_resolver_referencia',
  'refcheck_exportar_bibliografia', 'refcheck_consultar_fuentes', 'refcheck_consultar_catalogo_local',
  'refcheck_mantener_registro_local',
  'refcheck_listar_auditorias', 'refcheck_consultar_auditoria', 'refcheck_listar_referencias', 'refcheck_consultar_referencia',
  'refcheck_compartir_reporte', 'refcheck_revocar_comparticion', 'refcheck_eliminar_auditoria', 'refcheck_eliminar_datos',
]);
const PENDING = OPERATION_IDS.filter((id) => !id.endsWith('_consultar_operacion') && !IMPLEMENTED.has(id));

const declares = (id: OperationId, status: number) => String(status) in specOf(id).responses;
const writes = OPERATION_IDS.filter((id) => isWrite(policyOf(id)));
const confirmed = OPERATION_IDS.filter((id) => policyOf(id).confirmation);

describe('authorization matrix', () => {
  it('equals the published contracts', () => {
    const published = Object.entries(DOCUMENTS).flatMap(([service, document]) =>
      Object.entries(document.paths).flatMap(([path, item]) =>
        Object.entries(item).map(([method, spec]) => {
          const permissions = spec['x-permissions'] as string[];
          const headers = (spec.parameters ?? []).filter((p) => p.in === 'header' && p.required).map((p) => p.name);
          return [
            spec.operationId,
            {
              policy: { service, method: method.toUpperCase(), path, permission: permissions.join(), confirmation: spec['x-confirmation-policy'] === 'explicit' },
              headers: headers.sort(),
            },
          ];
        }),
      ),
    );
    const implemented = OPERATION_IDS.map((id) => [
      id,
      { policy: OPERATIONS[id], headers: [...(isWrite(policyOf(id)) ? ['Idempotency-Key'] : []), ...(policyOf(id).confirmation ? ['X-Confirmation-Id'] : [])] },
    ]);
    expect(Object.fromEntries(implemented)).toEqual(Object.fromEntries(published));
    expect(OPERATION_IDS).toHaveLength(35);
    expect(writes).toHaveLength(14);
    expect(confirmed).toHaveLength(13);
  });
});

describe('every operation over HTTP, with test-only handlers', () => {
  let app: App;
  beforeAll(async () => {
    app = await startApp({ limited: false });
  });
  afterAll(() => app.close());
  beforeEach(() => {
    app.world.visible = true;
    app.world.effects = [];
  });

  const expectProblem = async (id: OperationId, reply: Promise<{ status: number; headers: Headers; body: { code?: string } }>, status: number, code: string) => {
    const { status: actual, headers, body } = await reply;
    expect({ status: actual, code: body.code }).toEqual({ status, code });
    expect(headers.get('content-type')).toContain('application/problem+json');
    if (declares(id, status)) expect(contractError(id, status, body)).toBeNull();
    expect(app.world.effects).toEqual([]);
  };

  it.each(OPERATION_IDS)('%s accepts a valid call and answers with its schema', async (id) => {
    const { status, body } = await app.call(id, app.validHeaders(id));
    expect({ status, error: contractError(id, status, body) }).toEqual({ status: expect.any(Number) as number, error: null });
    expect(status).toBeLessThan(300);
  });

  it.each(OPERATION_IDS)('%s rejects a call without credentials', async (id) => {
    await expectProblem(id, app.call(id, { ...app.validHeaders(id), authorization: '' }), 401, 'AUTHENTICATION_REQUIRED');
  });

  it.each(OPERATION_IDS)('%s rejects credentials for another audience', async (id) => {
    const other = policyOf(id).service === 'g2.refcheck' ? 'g2.boomerang' : 'g2.refcheck';
    for (const aud of ['g1.syncnotes', other]) {
      await expectProblem(id, app.call(id, { ...app.validHeaders(id), authorization: `Bearer ${tokenFor(id, { aud })}` }), 401, 'AUTHENTICATION_REQUIRED');
    }
  });

  it.each(OPERATION_IDS)('%s rejects an identity without its permission', async (id) => {
    const scope = ['read', 'write', 'share', 'admin', 'coordination']
      .map((name) => `${policyOf(id).service.slice(3)}:${name}`)
      .filter((permission) => permission !== policyOf(id).permission)
      .join(' ');
    await expectProblem(id, app.call(id, { ...app.validHeaders(id), authorization: `Bearer ${tokenFor(id, { scope })}` }), 403, 'ACCESS_DENIED');
  });

  it.each(OPERATION_IDS.filter((id) => /:(admin|coordination)$/.test(policyOf(id).permission)))('%s rejects a USER that carries an elevated permission', async (id) => {
    await expectProblem(id, app.call(id, { ...app.validHeaders(id), authorization: `Bearer ${tokenFor(id, { role: 'USER' })}` }), 403, 'ACCESS_DENIED');
  });

  it.each(OPERATION_IDS.filter((id) => declares(id, 404)))('%s hides a resource the actor cannot see', async (id) => {
    app.world.visible = false;
    await expectProblem(id, app.call(id, app.validHeaders(id)), 404, 'RESOURCE_NOT_FOUND');
  });

  it.each(writes)('%s requires Idempotency-Key', async (id) => {
    const { 'idempotency-key': _, ...headers } = app.validHeaders(id);
    await expectProblem(id, app.call(id, headers), 422, 'INVALID_OR_INSUFFICIENT_INPUT');
  });

  it.each(confirmed)('%s rejects a missing or invented confirmation', async (id) => {
    const { 'x-confirmation-id': _, ...headers } = app.validHeaders(id);
    await expectProblem(id, app.call(id, headers), 403, 'ACCESS_DENIED');
    await expectProblem(id, app.call(id, { ...headers, 'x-confirmation-id': 'invented' }), 403, 'ACCESS_DENIED');
  });

  it.each(OPERATION_IDS.filter((id) => specOf(id).requestBody))('%s rejects an invalid body and an owner chosen by the client', async (id) => {
    await expectProblem(id, app.call(id, app.validHeaders(id), { body: [] }), 422, 'INVALID_OR_INSUFFICIENT_INPUT');
    const body = { ...(specOf(id).requestBody?.content['application/json']?.example as object), ownerId: 'student-b' };
    await expectProblem(id, app.call(id, app.validHeaders(id), { body }), 422, 'INVALID_OR_INSUFFICIENT_INPUT');
  });

  it.each(OPERATION_IDS.filter((id) => declares(id, 422) && specOf(id).parameters?.some((p) => p.in === 'query')))('%s rejects an unknown filter', async (id) => {
    const url = `${validUrl(id)}${validUrl(id).includes('?') ? '&' : '?'}ownerId=student-b`;
    await expectProblem(id, app.call(id, app.validHeaders(id), { url }), 422, 'INVALID_OR_INSUFFICIENT_INPUT');
  });

  it('denies a route that has no row in the matrix, even with a valid identity', async () => {
    const { status, body } = await app.send('GET', '/unlisted', { authorization: `Bearer ${tokenFor('refcheck_consultar_fuentes')}` });
    expect({ status, code: body.code }).toEqual({ status: 403, code: 'ACCESS_DENIED' });
  });
});

describe('real application', () => {
  it('checks both real polling routes before revealing any job', async () => {
    const app = await startApp({ doubles: false, limited: false });
    try {
      for (const id of ['boomerang_consultar_operacion', 'refcheck_consultar_operacion'] as const) {
        expect((await app.call(id)).status).toBe(401);
        expect((await app.call(id, app.validHeaders(id))).status).toBe(404);
      }
    } finally {
      await app.close();
    }
  });

  it('distinguishes protected controllers from unregistered operations', async () => {
    const app = await startApp({ doubles: false, limited: false });
    try {
      for (const id of IMPLEMENTED) expect((await app.call(id)).status, id).toBe(401);
      for (const id of PENDING) expect((await app.call(id, app.validHeaders(id))).status, id).toBe(404);
    } finally {
      await app.close();
    }
  });
});
