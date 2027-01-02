import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { Outbox } from '../../src/events/outbox.js';
import { policyOf } from '../../src/shared/operations.js';
import { at, startExchanges } from '../boomerang/exchange-fixture.js';
import { contractError, NOW, signToken } from '../http/harness.js';

type Update = {
  eventId: string; type: string; resourceId: string; resourceVersion: number;
  data: { ownerId: string; state: string };
};
const contract = new URL('../../../../contracts/grupo2/grupo2.asyncapi.json', import.meta.url);
const spec = JSON.parse(readFileSync(contract, 'utf8')) as {
  components: { schemas: { boomerang_intercambio_actualizado: object } };
};
const ajv = new Ajv2020({ strict: false });
addFormats.default(ajv);
const valid = ajv.compile<Update>(spec.components.schemas.boomerang_intercambio_actualizado);

// Local consumer only. The effects are recorded before acknowledging delivery.
function inbox() {
  const received: Update[] = [];
  const applied: Update[] = [];
  const ids = new Set<string>();
  const versions = new Map<string, number>();
  const accept = (event: unknown) => {
    if (!valid(event)) throw new Error(ajv.errorsText(valid.errors));
    received.push(event);
    if (ids.has(event.eventId)) return;
    ids.add(event.eventId);
    const key = JSON.stringify([event.type, event.resourceId, event.data.ownerId]);
    if ((versions.get(key) ?? 0) >= event.resourceVersion) return;
    versions.set(key, event.resourceVersion);
    applied.push(event);
  };
  return { received, applied, accept, send: async (event: unknown) => { accept(event); } };
}

const { clock, jobs, exchange, send, close } = await startExchanges();
afterAll(close);
beforeEach(() => { clock.now = NOW; });
const relay = () => new Outbox(jobs, () => clock.now);

async function confirmTrio() {
  const x = await exchange({ answers: ['accepted', 'accepted', 'pending'] });
  expect(await x.respond(2, { decision: 'accept', expectedVersion: 1 }))
    .toMatchObject({ status: 200, data: { state: 'confirmed', version: 2 } });
  expect(await x.notices()).toEqual(['2 confirmed 0', '2 confirmed 1', '2 confirmed 2']);
  return x;
}

it('INT-03 · a second relay recovers the unacknowledged copy without notifying its owner twice', async () => {
  const x = await confirmTrio();
  const consumer = inbox();
  const second = relay();
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let applied!: () => void;
  const arrived = new Promise<void>(resolve => { applied = resolve; });
  const first = relay().deliverOne(async event => {
    consumer.accept(event);
    applied();
    await held;
  });
  try {
    // Let the first process stall after the effect, outside the database transaction.
    await Promise.race([arrived, first]);
    expect(consumer.applied).toHaveLength(1);
    for (let i = 0; i < 2; i++) expect(await second.deliverOne(consumer.send)).toBe('delivered');
    clock.now = new Date(+NOW + 29_999);
    expect(await second.deliverOne(consumer.send)).toBe('idle');
    clock.now = new Date(+NOW + 30_000);
    expect(await second.deliverOne(consumer.send)).toBe('delivered');
  } finally {
    release();
    await first;
  }
  expect(await first).toBe('superseded');
  expect(consumer.received).toHaveLength(4);
  expect(consumer.received[3]).toEqual(consumer.received[0]);
  expect(new Set(consumer.received.map(e => e.eventId)).size).toBe(3);
  expect(consumer.applied).toHaveLength(3);
  expect(consumer.applied.map(e => e.data.ownerId).sort()).toEqual(x.people.map(p => p + '-private').sort());
  expect(await second.metrics()).toMatchObject({ pending: 0, expired: 0, oldest: null });
});

it('INT-03 · a retried confirmation cannot undo a newer cancellation for any participant', async () => {
  const x = await confirmTrio();
  const consumer = inbox();
  const out = relay();
  const offline = () => Promise.reject(new Error('offline'));
  for (let i = 0; i < 3; i++) expect(await out.deliverOne(offline)).toBe('retry');
  clock.now = new Date(+NOW + 500);
  expect(await x.cancel(0, { expectedVersion: 2, reason: 'PRIVATE-NOTE' }))
    .toMatchObject({ status: 200, data: { state: 'cancelled', version: 3 } });
  for (let i = 0; i < 3; i++) expect(await out.deliverOne(consumer.send)).toBe('delivered');
  clock.now = new Date(+NOW + 1000);
  for (let i = 0; i < 3; i++) expect(await out.deliverOne(consumer.send)).toBe('delivered');
  expect(consumer.received.map(e => e.resourceVersion)).toEqual([3, 3, 3, 2, 2, 2]);
  expect(JSON.stringify(consumer.received)).not.toContain('PRIVATE-NOTE');
  expect(consumer.applied.map(e => e.data.state)).toEqual(['cancelled', 'cancelled', 'cancelled']);
  expect(consumer.applied.map(e => e.data.ownerId).sort()).toEqual(x.people.map(p => p + '-private').sort());
});

it('INT-03 · after retry expiry and purge only an authorized member can reconcile by HTTP', async () => {
  const x = await confirmTrio();
  const out = relay();
  clock.now = at(24);
  expect(await out.deliverOne(inbox().send)).toBe('idle');
  expect(await out.metrics()).toMatchObject({ pending: 0, expired: 3, oldest: NOW });
  clock.now = new Date(+at(168) - 1);
  await jobs.purge();
  expect(await x.notices()).toHaveLength(3);
  clock.now = at(168);
  await jobs.purge();
  expect(await x.notices()).toEqual([]);
  for (const i of [0, 1, 2]) {
    const view = await x.read(i);
    expect(view).toMatchObject({ state: 'confirmed', version: 2 });
    expect(view.sessions.map(s => s.sessionId).sort()).toEqual([x.id + '-' + i, x.id + '-' + ((i + 2) % 3)].sort());
  }
  const operation = 'boomerang_consultar_intercambio';
  const { service, permission } = policyOf(operation);
  const token = signToken({ sub: randomUUID(), aud: service, scope: permission }, { now: clock.now });
  const denied = await send('GET', '/api/v1/boomerang/intercambios/' + x.id, { authorization: 'Bearer ' + token });
  expect(denied).toMatchObject({ status: 404, body: { code: 'RESOURCE_NOT_FOUND' } });
  expect(contractError(operation, denied.status, denied.body)).toBeNull();
});
