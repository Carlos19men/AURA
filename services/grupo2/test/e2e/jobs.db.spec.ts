import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ACADEMIC_CATALOG, LocalAcademicCatalog } from '../../src/boomerang/academic-catalog.js';
import { CALENDAR_CONNECTIONS, noCalendarConnections } from '../../src/boomerang/calendar.js';
import { ManualRounds } from '../../src/boomerang/rounds/worker.js';
import { Jobs } from '../../src/operations/jobs.js';
import { LocalAnalyzer } from '../../src/refcheck/analysis/analysis.js';
import { REFERENCE_ANALYZER } from '../../src/refcheck/intake/analyzer.js';
import { IntakeWorker } from '../../src/refcheck/intake/worker.js';
import { CONFIRMATIONS, LocalConfirmations } from '../../src/shared/confirmations.js';
import { fingerprint } from '../../src/shared/fingerprint.js';
import { type OperationId, policyOf } from '../../src/shared/operations.js';
import { type App, contractError, NOW, signToken, startApp } from '../http/harness.js';

const url = process.env.G2_TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || new URL(url).searchParams.get('schema') !== 'grupo2') {
  throw new Error('Use a disposable _test database with schema=grupo2');
}

const owner = 'int04-' + randomUUID();
const other = owner + '-other';
const secret = randomUUID();
const env = { GRUPO2_MODE: 'integrated', DATABASE_URL: url, AURA_DELEGATED_TOKEN_SECRET: secret };
const grants = new LocalConfirmations();
const digests: string[] = [];
let server: App;

beforeAll(async () => {
  // Synthetic upstream ports only. Drive each real worker once, without the background polling loop.
  const loop = vi.spyOn(ManualRounds.prototype, 'onApplicationBootstrap').mockReturnValue();
  try {
    server = await startApp({ env, doubles: false, limited: false, configure: builder => {
      builder.overrideProvider(CONFIRMATIONS).useValue(grants);
      builder.overrideProvider(REFERENCE_ANALYZER).useValue(new LocalAnalyzer(() => NOW));
      builder.overrideProvider(ACADEMIC_CATALOG).useValue(new LocalAcademicCatalog());
      builder.overrideProvider(CALENDAR_CONNECTIONS).useValue({ ...noCalendarConnections, roundSubjects: () => [] });
    } });
  } finally {
    loop.mockRestore();
  }
});

afterAll(async () => {
  if (!server) return;
  try {
    const jobs: Jobs = server.app.get(Jobs);
    await jobs.transaction(async db => {
      await db.$executeRaw`DELETE FROM grupo2.outbox WHERE recipient=${owner}`;
      await db.$executeRaw`DELETE FROM grupo2.audits WHERE owner=${owner}`;
      await db.$executeRaw`DELETE FROM grupo2.rounds WHERE id IN
        (SELECT result->0->>'resourceId' FROM grupo2.jobs WHERE owner=${owner} AND kind='boomerang_iniciar_ronda')`;
      await db.$executeRaw`DELETE FROM grupo2.jobs WHERE owner=${owner}`;
      await db.$executeRaw`DELETE FROM grupo2.receipts WHERE subject=${owner}`;
      await db.$executeRaw`DELETE FROM grupo2.confirmations WHERE digest IN
        (SELECT jsonb_array_elements_text(${JSON.stringify(digests)}::jsonb))`;
    });
  } finally {
    await server.close();
  }
});

function confirm(operationId: OperationId, path: Record<string, string>, body: object) {
  const id = randomUUID();
  grants.grant(id, { subject: owner, operationId, inputFingerprint: fingerprint({ path, query: {}, body }),
    expiresAt: new Date(+NOW + 60_000) });
  digests.push(fingerprint(id));
  return { 'idempotency-key': randomUUID(), 'x-confirmation-id': id };
}

async function request(id: OperationId, path: string, expected: number, subject = owner,
  headers: Record<string, string> = {}, body?: object, target = server) {
  const { service, permission, method } = policyOf(id);
  const requestId = randomUUID();
  const token = signToken({ iss: 'aura.chat-api', azp: 'aura.chat-api', aud: service, sub: subject,
    scope: permission, role: service === 'g2.boomerang' ? 'ADMIN' : 'USER' }, { secret });
  const reply = await target.send(method, path, { ...headers, authorization: 'Bearer ' + token, 'x-request-id': requestId }, body);
  expect(reply.status, id).toBe(expected);
  expect(reply.headers.get('x-request-id')).toBe(requestId);
  expect(expected < 400 ? reply.body.meta?.requestId : reply.body.requestId).toBe(requestId);
  expect(contractError(id, expected, reply.body)).toBeNull();
  return reply.body.data;
}

type Start = 'refcheck_iniciar_auditoria' | 'boomerang_iniciar_ronda';

async function run(id: Start, headers: Record<string, string>, body: object) {
  const audit = id === 'refcheck_iniciar_auditoria';
  const poll = audit ? 'refcheck_consultar_operacion' : 'boomerang_consultar_operacion';
  const start = () => request(id, policyOf(id).path, 202, owner, headers, body);
  const accepted = await start() as { operationId: string; statusUrl: string };
  expect(await start()).toEqual(accepted);
  // Construct the only allowed polling route locally. Never follow a server-supplied URL.
  expect(accepted.operationId).toMatch(/^[a-zA-Z0-9_-]+$/);
  const path = policyOf(poll).path.replace('{operationId}', accepted.operationId);
  expect(accepted.statusUrl).toBe(path);
  await request(poll, path, 404, other);
  expect(await request(poll, path, 200)).toMatchObject({ status: 'queued' });
  const worker = audit ? server.app.get(IntakeWorker) : server.app.get(ManualRounds);
  expect(await worker.tick()).toBe(true);
  const result = await request(poll, path, 200) as { resultRefs: { resourceId: string }[] };
  expect(result).toMatchObject({ operationId: accepted.operationId, status: 'succeeded',
    resultRefs: [{ kind: audit ? 'audit' : 'round' }] });
  await request(poll, path, 404, other);
  expect(await start()).toEqual(accepted);
  return result.resultRefs[0]!.resourceId;
}

it('INT-04 · rejects an unverified confirmation with the default integrated ports', async () => {
  const target = await startApp({ env, doubles: false, limited: false });
  try {
    const id = 'boomerang_iniciar_ronda';
    const body = { note: null };
    await request(id, policyOf(id).path, 403, owner, confirm(id, {}, body), body, target);
  } finally {
    await target.close();
  }
});

it('INT-04 · an administrator confirms a round once and polls only their own job', async () => {
  const id = 'boomerang_iniciar_ronda';
  const body = { note: null };
  const headers = confirm(id, {}, body);
  await request(id, policyOf(id).path, 403, owner, headers, { note: 'changed' });
  const round = await run(id, headers, body);
  await request(id, policyOf(id).path, 403, owner, { ...headers, 'idempotency-key': randomUUID() }, body);
  await request('boomerang_consultar_ronda', '/api/v1/boomerang/rondas/' + round, 200);
});

it('INT-04 · a student submits once, reads their audit and confirms one resolution', async () => {
  const auditId = await run('refcheck_iniciar_auditoria', { 'idempotency-key': randomUUID() }, {
    label: null, styleHint: 'auto', source: { kind: 'pasted_references', text: 'Ríos, P. (2019). Datos en redes.' },
  });
  const root = '/api/v1/refcheck/auditorias/' + auditId;
  await request('refcheck_consultar_auditoria', root, 404, other);
  await request('refcheck_consultar_auditoria', root, 200);
  const list = await request('refcheck_listar_referencias', root + '/referencias', 200) as {
    items: { referenceId: string; candidates: { candidateId: string }[] }[];
  };
  const { referenceId, candidates } = list.items[0]!;
  const id = 'refcheck_resolver_referencia';
  const path = root + '/referencias/' + referenceId + '/resolucion';
  const body = { expectedVersion: 1, decision: { kind: 'select_candidate', candidateId: candidates[0]!.candidateId } };
  const headers = confirm(id, { auditId, referenceId }, body);
  await request(id, path, 403, other, headers, body);
  const first = await request(id, path, 200, owner, headers, body);
  expect(await request(id, path, 200, owner, headers, body)).toEqual(first);
  await request(id, path, 403, owner, { ...headers, 'idempotency-key': randomUUID() }, body);
});
