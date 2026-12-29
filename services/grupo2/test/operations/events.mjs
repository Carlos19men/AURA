import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { Outbox, recordChange } from '../../dist/events/outbox.js';

const spec = JSON.parse(readFileSync(new URL('../../../../contracts/grupo2/grupo2.asyncapi.json', import.meta.url), 'utf8'));
const ajv = addFormats(new Ajv2020({ strict: false }));
const validators = new Map(Object.entries(spec.components.messages).map(([key, msg]) =>
  [msg.name, ajv.compile(spec.components.schemas[key])]));

// Consumer simulator. A stale event never suppresses a distinct participant's copy.
function project(events) {
  const latest = new Map();
  for (const event of events) {
    const key = JSON.stringify([event.type, event.resourceId, event.data.ownerId]);
    if (event.resourceVersion > (latest.get(key)?.resourceVersion ?? 0)) latest.set(key, event);
  }
  return [...latest.values()];
}

export async function exerciseEvents(jobs, clock, advance, correlation, ids) {
  const relay = new Outbox(jobs, clock);
  const change = { kind: 'exchange', resourceId: 'ex1', correlationId: null, occurredAt: clock(),
    roundId: 'round1', state: 'confirmed', version: 2 };
  await assert.rejects(jobs.transaction(async db => {
    await recordChange(db, change, ['a', 'b']);
    throw new Error('rollback');
  }), /rollback/);
  assert.equal((await relay.metrics()).pending, 3);
  await jobs.transaction(async db => {
    for (const version of [2, 2, 3]) await recordChange(db, { ...change, version }, ['a', 'b', 'b']);
    await recordChange(db, { kind: 'session', resourceId: 's1', occurredAt: clock(), correlationId: 'r1',
      exchangeId: 'ex1', ratingDueAt: new Date(+clock() + 7 * 86400_000) }, ['a', 'b']);
  });
  assert.equal((await relay.metrics()).pending, 9);
  const received = [];
  const collect = async event => { received.push(event); };
  let first;
  const fail = async event => { first = event; throw Error('transport offline'); };
  assert.equal(await relay.deliverOne(fail), 'retry');
  for (let n = 0; n < 8; n++) assert.equal(await relay.deliverOne(collect), 'delivered');
  assert.equal(await relay.deliverOne(collect), 'idle');
  const original = first;
  advance(1000);
  assert.equal(await relay.deliverOne(fail), 'retry');
  assert.equal((await relay.metrics()).retries, 1);
  advance(1999);
  assert.equal(await relay.deliverOne(collect), 'idle');
  advance(1);
  assert.equal(await relay.deliverOne(collect), 'delivered');
  assert.deepEqual(received.at(-1), original);
  for (const event of received) {
    const validate = validators.get(event.type);
    assert.ok(validate(event), JSON.stringify(validate.errors));
  }
  const events = project([...received, ...received.toReversed()]);
  assert.equal(events.length, 7);
  assert.equal(events.filter(e => e.resourceId === 'ex1' && e.resourceVersion === 3).length, 2);
  const [ok, failed, timeout] = ids.map(id => events.find(e => e.resourceId === id));
  assert.equal(ok.correlationId, correlation);
  assert.equal(ok.data.auditId, 'audit-1');
  assert.equal(failed.data.errorCode, 'INTERNAL_ERROR');
  assert.equal(timeout.data.errorCode, 'PROCESSING_DEADLINE_EXCEEDED');
  assert.equal(timeout.data.auditId, null);
  assert.ok(!JSON.stringify(events).includes('PRIVATE-SYNTHETIC-DOC'));
  await jobs.transaction(db => recordChange(db, { ...change, version: 4 }, ['a']));
  advance(86400_000);
  assert.equal(await relay.deliverOne(collect), 'idle');
  assert.equal((await relay.metrics()).expired, 1);
}
