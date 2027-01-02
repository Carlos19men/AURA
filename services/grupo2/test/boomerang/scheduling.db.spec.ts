import { Logger } from '@nestjs/common';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FREE_BUSY, type ReadFreeBusy } from '../../src/boomerang/availability/adapters.js';
import { CALENDAR_CONNECTIONS, type LocalCalendarConnections } from '../../src/boomerang/calendar.js';
import { localMeetings, type Meeting, MEETINGS, type Meetings } from '../../src/boomerang/scheduling/meetings.js';
import { NOW } from '../http/harness.js';
import { at, DEADLINE, startExchanges } from './exchange-fixture.js';

// The test decides what the calendar does and sees every call.
const existing = new Map<string, Meeting>();
const calendar = { create: localMeetings.create, removed: [] as string[], fails: null as string | null };
const meetings: Meetings = {
  find: (meeting, turn) => existing.has(meeting.eventId) ? localMeetings.create(meeting, turn) : Promise.resolve(null),
  create: async (meeting, turn) => {
    const event = await calendar.create(meeting, turn);
    if (existing.has(meeting.eventId)) throw new Error('duplicated');
    existing.set(meeting.eventId, meeting);
    return event;
  },
  remove: id => {
    if (calendar.fails === 'all' || calendar.fails === id) return Promise.reject(new Error('private detail'));
    calendar.removed.push(id);
    return Promise.resolve(existing.delete(id) ? 'removed' : 'missing');
  },
};
// Busy hours by owner, or null when that calendar cannot be read.
const plans = new Map<string, { startAt: string; endAt: string }[] | null>();
const freeBusy: ReadFreeBusy = owner => plans.get(owner) === null ? Promise.reject(new Error('private detail'))
  : Promise.resolve({ busy: plans.get(owner) ?? [], readAt: NOW.toISOString() });
const { app, clock, worker, exchange, jobs, close } = await startExchanges(builder => {
  builder.overrideProvider(MEETINGS).useValue(meetings).overrideProvider(FREE_BUSY).useValue(freeBusy);
});
const connections: LocalCalendarConnections = app.get(CALENDAR_CONNECTIONS);
afterAll(close);
beforeEach(() => {
  clock.now = NOW;
  existing.clear();
  plans.clear();
  Object.assign(calendar, { create: localMeetings.create, removed: [], fails: null });
});
const down = () => Promise.reject(new Error('private detail'));
const accepted = ['accepted', 'accepted'] as ('accepted')[];
const confirmed = (shape = {}) => exchange({ state: 'confirmed', answers: accepted, ...shape });
/** Positions of the sessions whose event was removed. Earlier tests may leave their own work. */
const removedFrom = async (x: Awaited<ReturnType<typeof exchange>>) =>
  (await x.events()).flatMap((e, i) => calendar.removed.includes(e.id) && e.state === 'removed' ? i : []);
const minute = 60_000;
const drain = async () => { while (await worker.tick()); };
/** An event that Google never confirmed counts as absent after two searches, one minute apart. */
const removal = async () => {
  for (let i = 0; i < 2; i++) {
    clock.now = new Date(+clock.now + minute);
    await drain();
  }
};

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

it('BM-07 · a slow calendar does not delay an overdue answer', async () => {
  let release = () => {};
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let asked = false;
  const own = await startExchanges(builder => builder.overrideProvider(MEETINGS).useValue({ ...localMeetings,
    create: async (meeting, turn) => { asked = true; await waiting; return localMeetings.create(meeting, turn); } } satisfies Meetings));
  try {
    own.clock.now = NOW;
    const slow = await own.exchange({ state: 'confirmed', answers: accepted });
    const overdue = await own.exchange({ answers: ['accepted', 'pending'] });
    own.worker.onApplicationBootstrap();
    await expect.poll(() => asked).toBe(true);
    own.clock.now = DEADLINE;
    await expect.poll(async () => (await overdue.stored()).state, { timeout: 5000 }).toBe('cancelled');
    expect(await slow.stored()).toMatchObject({ state: 'confirmed' });
  } finally {
    release();
    await own.worker.onModuleDestroy();
    await own.close();
  }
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
    await removal();
    expect(await removedFrom(x)).toEqual([0, 1]);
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
    calendar.create = (meeting, turn) => { calls++; return localMeetings.create(meeting, turn); };
    clock.now = new Date(+at(limit) - 1 + minute);
    await drain();
    expect(calls).toBe(0);
    expect(await x.read()).toMatchObject({ state: 'cancelled', cancelReason: 'scheduling_failed', version: 2 });
    expect(await x.priority()).toEqual([0, 1]);
    await removal();
    expect(await removedFrom(x)).toEqual([0, 1]);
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
    calendar.create = () => Promise.resolve({ link: null });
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
    await removal();
    expect(await removedFrom(x)).toEqual([0, 1]);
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
    for (const { id } of await x.events()) existing.set(id, {} as Meeting);
    clock.now = at(74);
    await x.cancel(0, { expectedVersion: 1, reason: null });
    calendar.fails = 'all';
    await drain();
    expect(await removedFrom(x)).toEqual([]);
    calendar.fails = null;
    clock.now = new Date(+clock.now + minute);
    await drain();
    // The first session had already ended, so its event stays.
    expect(await removedFrom(x)).toEqual([1]);
    expect(await x.stored()).toMatchObject({ state: 'cancelled', next_attempt_at: null });
  });

  it('removes what an attempt in progress created if someone cancels meanwhile', async () => {
    const x = await confirmed();
    let early: boolean | undefined;
    calendar.create = async (meeting, turn) => {
      if (early === undefined) {
        await x.cancel(1, { expectedVersion: 1, reason: null });
        early = await worker.tick();
      }
      return localMeetings.create(meeting, turn);
    };
    expect(await worker.tick()).toBe(true);
    // Another process found nothing to remove yet, because this attempt had not ended.
    expect(early).toBe(false);
    expect(await x.read()).toMatchObject({ state: 'cancelled', cancelReason: 'cancelled_by_participant', version: 2 });
    await removal();
    expect(await removedFrom(x)).toEqual([0, 1]);
  });

  it('names each event before asking for it and completes the rest without repeating it', async () => {
    const x = await confirmed();
    const asked: Meeting[] = [];
    calendar.create = async (meeting, turn) => {
      asked.push(meeting);
      expect((await x.events()).map(e => e.state)).toEqual(['requested', 'requested']);
      if (asked.length === 2) throw new Error('private detail');
      return localMeetings.create(meeting, turn);
    };
    await drain();
    expect(await x.read()).toMatchObject({ state: 'confirmed', sessions: [{ state: 'proposed', meetingUrl: null }, { state: 'proposed', meetingUrl: null }] });
    expect((await x.events()).map(e => e.state)).toEqual(['created', 'requested']);
    calendar.create = (meeting, turn) => { asked.push(meeting); return localMeetings.create(meeting, turn); };
    clock.now = new Date(+NOW + minute);
    await drain();
    expect(await x.read()).toMatchObject({ state: 'scheduled' });
    expect(asked.map(m => m.sessionId)).toEqual([x.id + '-0', x.id + '-1', x.id + '-1']);
    expect(asked[0]!.attendees).toEqual([x.people[0] + '-private', x.people[1] + '-private']);
    // Google only accepts these characters.
    for (const { id } of await x.events()) expect(id).toMatch(/^[0-9a-v]{5,1024}$/);
  });

  it.each([
    ['someone took the hour', [{ startAt: at(73.5).toISOString(), endAt: at(76).toISOString() }]],
    ['a calendar cannot be read', null],
  ])('creates nothing while %s, and never moves the session', async (_name, busy) => {
    const x = await confirmed();
    const before = (await x.read()).sessions;
    plans.set(x.people[1] + '-private', busy);
    await drain();
    expect(await x.read()).toMatchObject({ state: 'confirmed', version: 1 });
    expect(existing.size).toBe(0);
    // Plans that only touch the session leave it free.
    plans.set(x.people[1] + '-private', [{ startAt: at(71).toISOString(), endAt: at(72).toISOString() }, { startAt: at(74).toISOString(), endAt: at(75).toISOString() }]);
    clock.now = new Date(+NOW + minute);
    await drain();
    const after = await x.read();
    expect(after.state).toBe('scheduled');
    expect(after.sessions.map(s => s.startAt)).toEqual(before.map(s => s.startAt));
  });

  it('cancels with priority if the clash is still there at the limit', async () => {
    const x = await confirmed();
    plans.set(x.people[0] + '-private', [{ startAt: at(72).toISOString(), endAt: at(73).toISOString() }]);
    clock.now = at(24);
    await drain();
    expect(await x.read()).toMatchObject({ state: 'cancelled', cancelReason: 'scheduling_failed' });
    expect(await x.priority()).toEqual([0, 1]);
  });

  it('does not take its own event for other plans after losing the answer', async () => {
    const x = await confirmed({ starts: [72, 75] });
    calendar.create = async (meeting, turn) => {
      existing.set(meeting.eventId, meeting);
      for (const owner of meeting.attendees) plans.set(owner, [{ startAt: meeting.startAt.toISOString(), endAt: meeting.endAt.toISOString() }]);
      await localMeetings.create(meeting, turn);
      throw new Error('private detail');
    };
    await drain();
    expect(await x.read()).toMatchObject({ state: 'confirmed' });
    calendar.create = localMeetings.create;
    clock.now = new Date(+NOW + minute);
    await drain();
    expect(await x.read()).toMatchObject({ state: 'scheduled' });
    expect(existing.size).toBe(2);
  });

  it('stops removing after a day, keeps what is left for a person and finishes when asked again', async () => {
    const x = await confirmed();
    await drain();
    clock.now = at(1);
    await x.cancel(0, { expectedVersion: 2, reason: null });
    const [first, second] = (await x.events()).map(e => e.id);
    calendar.fails = second!;
    let attempts = 0;
    while (true) {
      const { next_attempt_at: next } = await x.stored();
      if (!next) break;
      clock.now = new Date(Math.max(+clock.now, +(next as Date)));
      await drain();
      attempts++;
    }
    expect(attempts).toBe(13);
    expect(clock.now).toEqual(at(25));
    expect(await x.events()).toEqual([{ id: first, state: 'removed' }, { id: second, state: 'remove_failed' }]);
    expect(await x.read()).toMatchObject({ state: 'cancelled', version: 3 });
    calendar.fails = null;
    calendar.removed = [];
    await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.exchanges SET next_attempt_at=${clock.now}, removal_started_at=NULL WHERE id=${x.id}`);
    await drain();
    expect(calendar.removed).toEqual([second]);
    expect((await x.events()).map(e => e.state)).toEqual(['removed', 'removed']);
  });

  it('counts the removal limit from the first attempt, not from the cancellation', async () => {
    const x = await confirmed();
    await drain();
    await x.cancel(0, { expectedVersion: 2, reason: null });
    clock.now = at(25);
    calendar.fails = 'all';
    await drain();
    expect((await x.events()).map(e => e.state)).toEqual(['created', 'created']);
    calendar.fails = null;
    clock.now = new Date(+at(25) + minute);
    await drain();
    expect(await removedFrom(x)).toEqual([0, 1]);
  });

  it('does not trust a calendar that no longer knows an event it had created', async () => {
    const x = await confirmed();
    await drain();
    await x.cancel(0, { expectedVersion: 2, reason: null });
    const lost = [...existing];
    existing.clear();
    await drain();
    expect((await x.events()).map(e => e.state)).toEqual(['created', 'created']);
    for (const [id, meeting] of lost) existing.set(id, meeting);
    clock.now = new Date(+NOW + minute);
    await drain();
    expect(await removedFrom(x)).toEqual([0, 1]);
  });

  it('removes events created after their own removal, when an attempt outlived its turn', async () => {
    const x = await confirmed();
    let stalled = false;
    calendar.create = async (meeting, turn) => {
      if (!stalled) {
        stalled = true;
        await x.cancel(1, { expectedVersion: 1, reason: null });
        await removal();
        expect((await x.events()).map(e => e.state)).toEqual(['removed', 'removed']);
      }
      // This request was already on its way.
      return localMeetings.create(meeting, { ...turn, check: () => Promise.resolve() });
    };
    await worker.tick();
    expect(existing.size).toBeGreaterThan(0);
    await drain();
    expect(existing.size).toBe(0);
    expect(await x.events()).toMatchObject([{ state: 'removed' }, { state: 'removed' }]);
  });

  it('sends no more invitations once someone cancels', async () => {
    const x = await confirmed();
    let created = 0;
    calendar.create = async (meeting, turn) => {
      created++;
      await x.cancel(1, { expectedVersion: 1, reason: null });
      return localMeetings.create(meeting, turn);
    };
    await worker.tick();
    expect(created).toBe(1);
    clock.now = new Date(+NOW + minute);
    await drain();
    expect(existing.size).toBe(0);
  });

  it('creates nothing for a member whose permission is known to be revoked, and logs only the reason', async () => {
    const x = await confirmed();
    const warn = vi.spyOn(Logger, 'warn').mockImplementation(() => {});
    connections.set(x.people[0] + '-private', 'revoked');
    await drain();
    expect(existing.size).toBe(0);
    expect(warn.mock.calls.map(([text]) => text as string)).toEqual([`exchange=${x.id} calendar events were not created reason=EXTERNAL_AUTHORIZATION_REQUIRED`]);
    warn.mockRestore();
    connections.set(x.people[0] + '-private', 'connected');
    clock.now = new Date(+NOW + minute);
    await drain();
    expect(await x.read()).toMatchObject({ state: 'scheduled' });
  });
});
