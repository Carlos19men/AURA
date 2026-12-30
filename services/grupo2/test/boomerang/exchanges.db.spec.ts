import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { NOW } from '../http/harness.js';
import { DEADLINE, startExchanges } from './exchange-fixture.js';

const { clock, exchange, close } = await startExchanges();
afterAll(close);
beforeEach(() => { clock.now = NOW; });
const accept = (expectedVersion: number) => ({ expectedVersion, decision: 'accept' });
const reject = (expectedVersion: number) => ({ expectedVersion, decision: 'reject' });
const states = (view: { sessions: { state: string }[] }) => view.sessions.map(s => s.state);

describe('BM-05 · answers', () => {
  it('confirms only when everybody has accepted, and leaves the sessions for the calendar', async () => {
    const x = await exchange();
    expect((await x.respond(0, accept(1))).data).toMatchObject({ state: 'proposed', version: 2, myResponse: 'accepted', pendingResponses: 2 });
    expect((await x.respond(1, accept(2))).data).toMatchObject({ state: 'proposed', version: 3, pendingResponses: 1 });
    // Only changes of state are announced.
    expect(await x.notices()).toEqual([]);
    const { data } = await x.respond(2, accept(3));
    expect(data).toMatchObject({ state: 'confirmed', version: 4, pendingResponses: 0, cancelReason: null });
    expect(data.sessions).toMatchObject([{ state: 'proposed', meetingUrl: null }, { state: 'proposed', meetingUrl: null }]);
    expect(await x.notices()).toEqual(['4 confirmed 0', '4 confirmed 1', '4 confirmed 2']);
    expect(await x.stored()).toMatchObject({ confirmed_at: NOW, next_attempt_at: NOW });
  });

  it('dissolves everything on one refusal and gives priority only to those who had accepted', async () => {
    const x = await exchange({ answers: ['accepted', 'pending', 'pending'] });
    const { data } = await x.respond(1, reject(1));
    expect(data).toMatchObject({ state: 'cancelled', cancelReason: 'rejected', version: 2, myResponse: 'rejected', requeuedWithPriority: false });
    expect(states(data)).toEqual(['cancelled', 'cancelled']);
    expect(await x.priority()).toEqual([0]);
    expect(await x.read(0)).toMatchObject({ requeuedWithPriority: true });
    expect(await x.read(2)).toMatchObject({ state: 'cancelled', requeuedWithPriority: false });
    expect(await x.notices()).toEqual(['2 rejected 0', '2 rejected 1', '2 rejected 2']);
    // Nothing was ever created in the calendar.
    expect(await x.stored()).toMatchObject({ next_attempt_at: null });
    expect(await x.respond(2, accept(2))).toMatchObject({ status: 409, code: 'STATE_CONFLICT' });
  });

  it('refuses an old version, a second answer and an answer at the deadline without changing anything', async () => {
    const x = await exchange();
    await x.respond(0, accept(1));
    expect(await x.respond(1, accept(1))).toMatchObject({ status: 409, code: 'VERSION_OR_IDEMPOTENCY_CONFLICT' });
    for (const version of [1, 2]) expect(await x.respond(0, reject(version))).toMatchObject({ status: 409, code: 'STATE_CONFLICT' });
    clock.now = DEADLINE;
    expect(await x.respond(1, accept(2))).toMatchObject({ status: 409, code: 'STATE_CONFLICT' });
    clock.now = new Date(+DEADLINE - 1);
    expect(await x.read(1)).toMatchObject({ state: 'proposed', version: 2, myResponse: 'pending', pendingResponses: 2 });
    expect((await x.respond(1, accept(2))).status).toBe(200);
  });

  it('does not reveal an exchange to someone outside it', async () => {
    const [x, other] = [await exchange(), await exchange()];
    expect(await x.respond(other.people[0] + '-private', accept(1))).toMatchObject({ status: 404, code: 'RESOURCE_NOT_FOUND' });
    expect(await x.stored()).toMatchObject({ version: 1 });
  });

  it('repeats a stored answer for the same key and requires a confirmation for this decision', async () => {
    const x = await exchange();
    const key = { 'idempotency-key': randomUUID() };
    const first = await x.respond(0, accept(1), key);
    await x.respond(1, accept(2));
    expect(await x.respond(0, accept(1), key)).toEqual(first);
    expect(await x.respond(0, reject(1), key)).toMatchObject({ status: 409, code: 'VERSION_OR_IDEMPOTENCY_CONFLICT' });
    expect(await x.respond(2, accept(3), { 'x-confirmation-id': randomUUID() })).toMatchObject({ status: 403 });
    expect(await x.stored()).toMatchObject({ version: 3, state: 'proposed' });
  });
});
