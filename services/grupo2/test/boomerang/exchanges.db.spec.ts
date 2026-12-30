import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { NOW, tokenFor } from '../http/harness.js';
import { at, DEADLINE, startExchanges } from './exchange-fixture.js';

const { clock, send, exchange, jobs, close } = await startExchanges();
afterAll(close);
beforeEach(() => { clock.now = NOW; });
const accept = (expectedVersion: number) => ({ expectedVersion, decision: 'accept' });
const reject = (expectedVersion: number) => ({ expectedVersion, decision: 'reject' });
const leave = (expectedVersion: number, reason: string | null = null) => ({ expectedVersion, reason });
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
    for (const write of [x.respond(other.people[0] + '-private', accept(1)), x.cancel(other.people[0] + '-private', leave(1))]) {
      expect(await write).toMatchObject({ status: 404, code: 'RESOURCE_NOT_FOUND' });
    }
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

describe('BM-05 · cancellations', () => {
  it.each(['confirmed', 'scheduled'])('dissolves a %s exchange and gives priority to everyone else', async state => {
    const x = await exchange({ state, answers: ['accepted', 'accepted', 'accepted'] });
    const { data } = await x.cancel(1, leave(1, 'motivo privado'));
    expect(data).toMatchObject({ state: 'cancelled', cancelReason: 'cancelled_by_participant', version: 2, myResponse: 'accepted', requeuedWithPriority: false });
    expect(states(data)).toEqual(['cancelled', 'cancelled']);
    expect(await x.priority()).toEqual([0, 2]);
    expect(await x.notices()).toEqual([0, 1, 2].map(i => `2 cancelled_by_participant ${i}`));
    expect(await x.stored()).toMatchObject({ cancelled_by: x.people[1], cancel_note: 'motivo privado', next_attempt_at: NOW });
    for (const who of [0, 1, 2]) expect(JSON.stringify(await x.read(who))).not.toContain('motivo privado');
    const notices = await jobs.transaction(db => db.$queryRaw`SELECT payload FROM grupo2.outbox WHERE resource_id=${x.id}`);
    expect(JSON.stringify(notices)).not.toContain('motivo privado');
    expect(await x.cancel(0, leave(2))).toMatchObject({ status: 409, code: 'STATE_CONFLICT' });
  });

  it('lets someone withdraw from a proposal only after accepting it', async () => {
    const x = await exchange({ answers: ['accepted', 'pending', 'pending'] });
    expect(await x.cancel(1, leave(1))).toMatchObject({ status: 409, code: 'STATE_CONFLICT' });
    expect(await x.cancel(0, leave(9))).toMatchObject({ status: 409, code: 'VERSION_OR_IDEMPOTENCY_CONFLICT' });
    // From the deadline on, the proposal has expired even if nobody has recorded it yet.
    clock.now = DEADLINE;
    expect(await x.cancel(0, leave(1))).toMatchObject({ status: 409, code: 'STATE_CONFLICT' });
    clock.now = NOW;
    expect((await x.cancel(0, leave(1))).data).toMatchObject({ state: 'cancelled', pendingResponses: 2 });
    expect(await x.priority()).toEqual([1, 2]);
  });

  it('keeps a session that already ended, and refuses once all of them have', async () => {
    const [x, over] = [await exchange({ state: 'scheduled', answers: ['accepted', 'accepted'], starts: [72, 80] }),
      await exchange({ state: 'scheduled', answers: ['accepted', 'accepted'], starts: [72, 73] })];
    clock.now = at(74);
    expect(states((await x.cancel(0, leave(1))).data)).toEqual(['scheduled', 'cancelled']);
    expect(await over.cancel(0, leave(1))).toMatchObject({ status: 409, code: 'STATE_CONFLICT' });
  });

  it('frees the weekly place of its members', async () => {
    const x = await exchange({ state: 'scheduled', answers: ['accepted', 'accepted'] });
    const reasons = async () => {
      const operation = 'boomerang_consultar_perfil';
      const reply = await send('GET', '/api/v1/boomerang/perfil', { authorization: 'Bearer ' + tokenFor(operation, { sub: x.people[1] + '-private' }) });
      return (reply.body.data as { eligibility: { reasons: string[] } }).eligibility.reasons;
    };
    expect(await reasons()).toContain('weekly_limit_reached');
    await x.cancel(0, leave(1));
    expect(await reasons()).not.toContain('weekly_limit_reached');
  });
});

describe('BM-05 · simultaneous decisions', () => {
  // Two requests for the same version. One applies and the other must read again.
  it.each([
    ['two acceptances', ['accepted', 'pending', 'pending'], 'proposed', 'respond', 'respond'],
    ['an acceptance and a withdrawal', ['accepted', 'accepted', 'pending'], 'proposed', 'cancel', 'respond'],
    ['two withdrawals', ['accepted', 'accepted', 'accepted'], 'scheduled', 'cancel', 'cancel'],
  ] as const)('applies only one of %s', async (_name, answers, state, first, second) => {
    for (let i = 0; i < 5; i++) {
      const x = await exchange({ state, answers: [...answers] });
      const body = { respond: accept(1), cancel: leave(1) };
      const replies = await Promise.all([x[first](1, body[first]), x[second](2, body[second])]);
      expect(replies.map(r => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
      expect(await x.stored()).toMatchObject({ version: 2 });
      expect((await x.notices()).length).toBeLessThanOrEqual(3);
    }
  });

  it('dissolves two exchanges with the same people at once without a deadlock', async () => {
    const [x, y] = [await exchange({ state: 'scheduled', answers: ['accepted', 'accepted', 'accepted'] }),
      await exchange({ state: 'scheduled', answers: ['accepted', 'accepted', 'accepted'] })];
    await jobs.transaction(async db => {
      // The second exchange has the members of the first one, in the opposite order.
      await db.$executeRaw`DELETE FROM grupo2.sessions WHERE exchange_id=${y.id}`;
      await db.$executeRaw`DELETE FROM grupo2.exchange_members WHERE exchange_id=${y.id}`;
      for (const person of x.people.toReversed()) {
        await db.$executeRaw`INSERT INTO grupo2.exchange_members(exchange_id,participant_id,response) VALUES(${y.id},${person},'accepted')`;
      }
      for (const [i, person] of x.people.entries()) {
        await db.$executeRaw`INSERT INTO grupo2.sessions(id,exchange_id,teacher_id,learner_id,subject_id,topic_ids,start_at,end_at,modality,state)
          VALUES(${y.id + '-' + i},${y.id},${person},${x.people[(i + 1) % 3]},'subject-example-01',ARRAY[]::text[],${at(90 + i)},${at(91 + i)},'online','scheduled')`;
      }
    });
    const replies = await Promise.all([x.cancel(0, leave(1)), y.cancel(x.people[2] + '-private', leave(1))]);
    expect(replies.map(r => r.status)).toEqual([200, 200]);
    expect(await x.priority()).toEqual([0, 1, 2]);
  });
});
