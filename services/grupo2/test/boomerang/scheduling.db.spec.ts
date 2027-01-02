import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { localMeetings, MEETINGS, type Meetings } from '../../src/boomerang/scheduling/meetings.js';
import { NOW } from '../http/harness.js';
import { at, DEADLINE, startExchanges } from './exchange-fixture.js';

// The test decides what the calendar does and sees every call.
const calendar = { create: localMeetings.create, removed: [] as string[], fails: false };
const meetings: Meetings = {
  create: (list, signal) => calendar.create(list, signal),
  remove: ids => {
    if (calendar.fails) return Promise.reject(new Error('private detail'));
    calendar.removed.push(...ids);
    return Promise.resolve();
  },
};
const { clock, worker, exchange, jobs, close } = await startExchanges(builder => builder.overrideProvider(MEETINGS).useValue(meetings));
afterAll(close);
beforeEach(() => {
  clock.now = NOW;
  Object.assign(calendar, { create: localMeetings.create, removed: [], fails: false });
});
const down = () => Promise.reject(new Error('private detail'));
const accepted = ['accepted', 'accepted'] as ('accepted')[];
const confirmed = (shape = {}) => exchange({ state: 'confirmed', answers: accepted, ...shape });
const removedFrom = (id: string) => calendar.removed.filter(session => session.startsWith(id)).sort();
const minute = 60_000;
const drain = async () => { while (await worker.tick()); };

it('BM-05 · claims one calendar task at a time even when PostgreSQL expects a nearly empty table', async () => {
  const waiting = [await confirmed()];
  // With these statistics the planner may repeat a subquery for every row it finds later.
  await jobs.transaction(db => db.$executeRaw`ANALYZE grupo2.exchanges`);
  for (let i = 0; i < 4; i++) waiting.push(await confirmed());
  await worker.tick();
  const due = await Promise.all(waiting.map(async x => (await x.stored()).next_attempt_at));
  expect(due.filter(time => time !== null)).toEqual([NOW, NOW, NOW, NOW]);
  await drain();
});

describe('BM-05 · answers that never came', () => {
  it('dissolves a proposal at its deadline, once, with priority for those who had accepted', async () => {
    const x = await exchange({ answers: ['accepted', 'pending', 'accepted'] });
    clock.now = new Date(+DEADLINE - 1);
    expect(await worker.tick()).toBe(false);
    clock.now = DEADLINE;
    await Promise.all([worker.tick(), worker.tick()]);
    await drain();
    expect(await x.read(1)).toMatchObject({ state: 'cancelled', cancelReason: 'response_expired', version: 2, requeuedWithPriority: false });
    expect(await x.priority()).toEqual([0, 2]);
    expect(await x.notices()).toEqual([0, 1, 2].map(i => `2 response_expired ${i}`));
  });
});

describe('BM-05 · the worker returns late', () => {
  it('leaves no pending session when a proposal expires after its sessions', async () => {
    const x = await exchange({ answers: ['accepted', 'pending'], starts: [72, 73] });
    clock.now = at(75);
    await drain();
    const view = await x.read();
    expect(view).toMatchObject({ state: 'cancelled', cancelReason: 'response_expired' });
    expect(view.sessions.map(s => s.state)).toEqual(['cancelled', 'cancelled']);
    expect(calendar.removed).toEqual([]);
  });

  it('removes the event of a past session that was created but never scheduled', async () => {
    const x = await confirmed({ starts: [72, 80] });
    calendar.create = down;
    await drain();
    clock.now = at(74);
    await drain();
    const view = await x.read();
    expect(view).toMatchObject({ state: 'cancelled', cancelReason: 'scheduling_failed' });
    expect(view.sessions.map(s => s.state)).toEqual(['cancelled', 'cancelled']);
    clock.now = new Date(+at(74) + minute);
    await drain();
    expect(removedFrom(x.id)).toEqual([x.id + '-0', x.id + '-1']);
  });

  it.each([
    ['24 hours after the confirmation', [72, 73], 24],
    ['2 hours before the first session', [21, 20], 18],
  ])('does not retry %s even if the calendar works again', async (_name, starts, limit) => {
    const x = await confirmed({ starts });
    clock.now = new Date(+at(limit) - 1);
    calendar.create = down;
    await drain();
    expect(await x.read()).toMatchObject({ state: 'confirmed' });
    let calls = 0;
    calendar.create = (list, signal) => { calls++; return localMeetings.create(list, signal); };
    clock.now = new Date(+at(limit) - 1 + minute);
    await drain();
    expect(calls).toBe(0);
    expect(await x.read()).toMatchObject({ state: 'cancelled', cancelReason: 'scheduling_failed', version: 2 });
    expect(await x.priority()).toEqual([0, 1]);
    clock.now = new Date(+clock.now + minute);
    await drain();
    expect(removedFrom(x.id)).toEqual([x.id + '-0', x.id + '-1']);
  });
});

describe('BM-05 · calendar', () => {
  it('schedules a confirmed exchange once and shows the link only then', async () => {
    const x = await confirmed();
    expect((await x.read()).sessions).toMatchObject([{ meetingUrl: null }, { meetingUrl: null }]);
    await drain();
    const view = await x.read();
    expect(view).toMatchObject({ state: 'scheduled', version: 2 });
    for (const s of view.sessions) expect(s).toMatchObject({ state: 'scheduled', meetingUrl: 'https://meet.example.invalid/' + s.sessionId });
    expect(await x.notices()).toEqual(['2 scheduled 0', '2 scheduled 1']);
    clock.now = at(1);
    expect(await worker.tick()).toBe(false);
  });

  it('shows the campus of a session in person, without a link or a guaranteed room', async () => {
    const x = await confirmed({ online: false });
    await drain();
    expect((await x.read()).sessions[0]).toMatchObject({ state: 'scheduled', meetingUrl: null,
      location: { campusId: 'campus-example-01', roomText: null, roomAvailabilityGuaranteed: false } });
  });

  it('retries every minute while the exchange stays confirmed', async () => {
    const x = await confirmed();
    calendar.create = down;
    await drain();
    expect(await x.read()).toMatchObject({ state: 'confirmed', version: 1 });
    // An answer without the link of an online session is not enough either.
    calendar.create = () => Promise.resolve(new Map());
    clock.now = new Date(+NOW + minute);
    await drain();
    expect(await x.read()).toMatchObject({ state: 'confirmed', version: 1 });
    calendar.create = localMeetings.create;
    expect(await worker.tick()).toBe(false);
    clock.now = new Date(+NOW + 2 * minute);
    await drain();
    expect(await x.read()).toMatchObject({ state: 'scheduled', version: 2 });
  });

  it.each([
    ['24 hours after the confirmation', [72, 73], 24],
    ['2 hours before the first session', [21, 20], 18],
  ])('gives up %s, with priority for everyone', async (_name, starts, limit) => {
    const x = await confirmed({ starts });
    calendar.create = down;
    clock.now = new Date(+at(limit) - 1);
    await drain();
    expect(await x.read()).toMatchObject({ state: 'confirmed' });
    clock.now = new Date(+at(limit) + minute);
    await drain();
    expect(await x.read()).toMatchObject({ state: 'cancelled', cancelReason: 'scheduling_failed', requeuedWithPriority: true });
    expect(await x.priority()).toEqual([0, 1]);
    // The failed attempts may have created some of the events.
    clock.now = new Date(+clock.now + minute);
    await drain();
    expect(removedFrom(x.id)).toEqual([x.id + '-0', x.id + '-1']);
  });

  it('still tries once if it was confirmed at the last moment, but never after the session starts', async () => {
    const [late, started] = [await confirmed({ starts: [2, 3] }), await confirmed({ starts: [1, 4] })];
    clock.now = at(1);
    await drain();
    expect(await late.read()).toMatchObject({ state: 'scheduled' });
    expect(await started.read()).toMatchObject({ state: 'cancelled', cancelReason: 'scheduling_failed' });
  });

  it('removes the events of a cancelled exchange and repeats until the calendar answers', async () => {
    const x = await exchange({ state: 'scheduled', answers: accepted, starts: [72, 80] });
    clock.now = at(74);
    await x.cancel(0, { expectedVersion: 1, reason: null });
    calendar.fails = true;
    await drain();
    expect(removedFrom(x.id)).toEqual([]);
    calendar.fails = false;
    clock.now = new Date(+clock.now + minute);
    await drain();
    // The first session had already ended, so its event stays.
    expect(removedFrom(x.id)).toEqual([x.id + '-1']);
    expect(await x.stored()).toMatchObject({ state: 'cancelled', next_attempt_at: null });
  });

  it('removes what an attempt in progress created if someone cancels meanwhile', async () => {
    const x = await confirmed();
    let early: boolean | undefined;
    calendar.create = async (list, signal) => {
      await x.cancel(1, { expectedVersion: 1, reason: null });
      early = await worker.tick();
      return localMeetings.create(list, signal);
    };
    expect(await worker.tick()).toBe(true);
    // Another process found nothing to remove yet, because this attempt had not ended.
    expect(early).toBe(false);
    expect(await x.read()).toMatchObject({ state: 'cancelled', cancelReason: 'cancelled_by_participant', version: 2 });
    clock.now = new Date(+NOW + minute);
    await drain();
    expect(removedFrom(x.id)).toEqual([x.id + '-0', x.id + '-1']);
  });
});
