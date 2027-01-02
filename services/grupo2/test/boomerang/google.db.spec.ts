import { Logger } from '@nestjs/common';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { FREE_BUSY } from '../../src/boomerang/availability/adapters.js';
import { GoogleFreeBusy } from '../../src/boomerang/providers/freebusy.js';
import { GoogleMeetings } from '../../src/boomerang/providers/meetings.js';
import { CALENDAR_CONNECTIONS, type LocalCalendarConnections } from '../../src/boomerang/calendar.js';
import { MEETINGS } from '../../src/boomerang/scheduling/meetings.js';
import { NOW } from '../http/harness.js';
import { at, startExchanges } from './exchange-fixture.js';
import { EVENTS_SCOPE, FREE_BUSY_SCOPE, googleError, startGoogle } from './google-fake.js';

// The real worker, database and adapters. Only Google and the platform that lends the accounts are simulated.
const google = await startGoogle();
const withdrawn = new Set<string>();
const freeBusy = new GoogleFreeBusy(owner => Promise.resolve(withdrawn.has(owner) ? null : Object.assign(google.access(owner, FREE_BUSY_SCOPE), { owner })), () => NOW);
const meetings = new GoogleMeetings(() => Promise.resolve(Object.assign(google.access('organizer', EVENTS_SCOPE), { calendarId: 'tutoring' })),
  owner => Promise.resolve(owner + '@example.invalid'));
const { app, clock, jobs, worker, exchange, close } = await startExchanges(builder => builder
  .overrideProvider(FREE_BUSY).useValue(freeBusy.read.bind(freeBusy)).overrideProvider(MEETINGS).useValue(meetings));
const connections: LocalCalendarConnections = app.get(CALENDAR_CONNECTIONS);
afterAll(async () => { await close(); await google.close(); });
beforeEach(async () => {
  // An earlier test may leave an exchange waiting for its next attempt.
  await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.exchanges SET next_attempt_at=NULL WHERE next_attempt_at IS NOT NULL`);
  clock.now = NOW;
  withdrawn.clear();
  google.requests.length = 0;
  google.events.clear();
  google.links = [];
  google.busy.clear();
  google.interrupt = () => undefined;
});
const confirmed = () => exchange({ state: 'confirmed', answers: ['accepted', 'accepted'] });
const drain = async () => { while (await worker.tick()); };
const later = (minutes: number) => { clock.now = new Date(+clock.now + minutes * 60_000); };
const states = () => [...google.events.values()].map(e => e.status);
const creations = () => google.requests.filter(r => r.method === 'POST' && r.path.endsWith('/events'));

it('BM-07 · a lost answer leaves one event per session and the link appears only when all are ready', async () => {
  const x = await confirmed();
  google.interrupt = r => r.method === 'POST' && creations().length === 1 && r.path.endsWith('/events') ? 'lose' : undefined;
  await drain();
  expect(await x.read()).toMatchObject({ state: 'confirmed', sessions: [{ meetingUrl: null }, { meetingUrl: null }] });
  // Google already blocks the hour of the first event for both members.
  for (const person of x.people) google.busy.set(person + '-private', [{ start: at(72).toISOString(), end: at(73).toISOString() }]);
  later(1);
  await drain();
  const view = await x.read();
  expect(view.state).toBe('scheduled');
  for (const s of view.sessions) expect(s.meetingUrl).toMatch(/^https:\/\//);
  expect(creations()).toHaveLength(2);
  expect([...google.events.keys()].sort()).toEqual((await x.events()).map(e => e.id!).sort());
  // The students' accounts only answered for their busy hours.
  const byStudents = google.requests.filter(r => r.account !== 'organizer');
  expect(new Set(byStudents.map(r => r.path))).toEqual(new Set(['/calendar/v3/freeBusy']));
});

it('BM-07 · an outage after the first event ends without any event left', async () => {
  const x = await confirmed();
  google.interrupt = r => r.method === 'POST' && r.path.endsWith('/events') && creations().length > 1 ? googleError(503, 'backendError') : undefined;
  await drain();
  expect(states()).toEqual(['confirmed']);
  expect((await x.events()).map(e => e.state)).toEqual(['created', 'requested']);
  clock.now = at(24);
  await drain();
  expect(await x.read()).toMatchObject({ state: 'cancelled', cancelReason: 'scheduling_failed' });
  later(1);
  await drain();
  expect(states()).toEqual(['cancelled']);
  // Google may still create the second one after that answer, so it stays in doubt.
  expect((await x.events()).map(e => e.state)).toEqual(['removed', 'requested']);
});

it('BM-07 · nothing is created while a member has withdrawn the permission', async () => {
  const x = await confirmed();
  withdrawn.add(x.people[1] + '-private');
  await drain();
  expect(await x.read()).toMatchObject({ state: 'confirmed' });
  expect(google.events.size).toBe(0);
  withdrawn.clear();
  later(1);
  await drain();
  expect(await x.read()).toMatchObject({ state: 'scheduled' });
});

const isCreation = (r: typeof google.requests[number]) => r.method === 'POST' && r.path.endsWith('/events');
/** The second event exists in Google, but its answer never came. */
async function halfKnown() {
  const x = await confirmed();
  google.interrupt = r => isCreation(r) && creations().length === 2 ? 'lose' : undefined;
  await drain();
  expect(await x.read()).toMatchObject({ state: 'confirmed' });
  expect(google.events.size).toBe(2);
  google.interrupt = () => undefined;
  google.requests.length = 0;
  later(1);
  return x;
}

it.each([
  ['the platform no longer lends the account', (owner: string) => withdrawn.add(owner)],
  ['the connection is known to be revoked', (owner: string) => connections.set(owner, 'revoked')],
])('BM-07 · events that already exist are not published when %s', async (_name, revoke) => {
  const x = await halfKnown();
  revoke(x.people[0] + '-private');
  await drain();
  expect(await x.read()).toMatchObject({ state: 'confirmed', sessions: [{ meetingUrl: null }, { meetingUrl: null }] });
  expect(google.requests.filter(r => !['GET', 'POST'].includes(r.method) || isCreation(r))).toEqual([]);
  withdrawn.clear();
  connections.set(x.people[0] + '-private', 'connected');
  later(1);
  await drain();
  expect(await x.read()).toMatchObject({ state: 'scheduled' });
});

it('BM-07 · a permission withdrawn during the first invitation stops the second', async () => {
  const x = await confirmed();
  google.interrupt = r => { if (isCreation(r)) withdrawn.add(x.people[1] + '-private'); };
  await drain();
  expect(creations()).toHaveLength(1);
  expect(await x.read()).toMatchObject({ state: 'confirmed' });
});

it('BM-07 · a permission withdrawn during the last invitation prevents publishing the links', async () => {
  const x = await confirmed();
  google.interrupt = r => { if (isCreation(r) && creations().length === 2) withdrawn.add(x.people[1] + '-private'); };
  await drain();
  expect(google.events.size).toBe(2);
  expect(await x.read()).toMatchObject({ state: 'confirmed', sessions: [{ meetingUrl: null }, { meetingUrl: null }] });
});

const gate = () => { let open = () => {}; const wait = new Promise<void>(resolve => { open = resolve; }); return { open, wait }; };

it('BM-07 · a permission withdrawn while another calendar is being read stops every invitation', async () => {
  const x = await confirmed();
  const [first, second] = x.people.map(p => p + '-private') as [string, string];
  let readings = 0;
  // Just before the first invitation: the other calendar had already answered.
  google.interrupt = async r => {
    if (r.account !== second || ++readings !== 2) return;
    await expect.poll(() => google.requests.filter(q => q.account === first).length).toBe(2);
    connections.set(first, 'revoked');
  };
  await drain();
  expect(readings).toBe(2);
  expect(creations()).toEqual([]);
  expect(await x.read()).toMatchObject({ state: 'confirmed' });
});

it('BM-07 · a permission withdrawn while waiting to publish keeps the links hidden and ends without events', async () => {
  const x = await confirmed();
  let blocking: Promise<unknown> | undefined;
  google.interrupt = async r => {
    if (!r.path.endsWith('/freeBusy') || creations().length < 2 || blocking) return;
    const locked = gate();
    blocking = jobs.transaction(async db => {
      await db.$queryRaw`SELECT id FROM grupo2.exchanges WHERE id=${x.id} FOR UPDATE`;
      locked.open();
      await expect.poll(async () => (await jobs.transaction(other => other.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n
        FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'`))[0]!.n).toBeGreaterThan(0);
      connections.set(x.people[0] + '-private', 'revoked');
    });
    await locked.wait;
  };
  await worker.tick();
  expect(blocking).toBeDefined();
  await blocking;
  expect(await x.read()).toMatchObject({ state: 'confirmed', sessions: [{ meetingUrl: null }, { meetingUrl: null }] });
  expect((await x.events()).map(e => e.state)).toEqual(['created', 'created']);
  clock.now = at(24);
  await drain();
  expect(await x.read()).toMatchObject({ state: 'cancelled', cancelReason: 'scheduling_failed' });
  later(1);
  await drain();
  expect(states()).toEqual(['cancelled', 'cancelled']);
  expect((await x.events()).map(e => e.state)).toEqual(['removed', 'removed']);
});

// The removal looks before Google applies a creation whose answer never comes.
it.each([0, 1, 3])('BM-07 · an invitation with a lost answer is removed when the creation lands %i minutes after the cancellation', async minutes => {
  const x = await confirmed();
  const post = gate();
  google.interrupt = async r => {
    if (!isCreation(r)) return;
    await post.wait;
    return 'lose';
  };
  const creating = worker.tick();
  await expect.poll(() => creations().length).toBe(1);
  await x.cancel(0, { expectedVersion: 1, reason: null });
  // The attempt keeps its turn for one minute.
  for (let i = 0; i <= minutes; i++) {
    await drain();
    if (i < minutes) later(1);
  }
  post.open();
  await creating;
  expect(states()).toEqual(['confirmed']);
  for (let i = 0; i < 3; i++) { later(1); await drain(); }
  expect(states()).toEqual(['cancelled']);
  expect((await x.events()).map(e => e.state)).toEqual(['removed', 'removed']);
  expect(await x.stored()).toMatchObject({ next_attempt_at: null });
});

it('BM-07 · a removal that ends after the lost creation does not declare the event absent', async () => {
  const x = await confirmed();
  const [post, search] = [gate(), gate()];
  google.interrupt = async r => {
    if (isCreation(r)) { await post.wait; return 'lose'; }
  };
  const creating = worker.tick();
  await expect.poll(() => creations().length).toBe(1);
  await x.cancel(0, { expectedVersion: 1, reason: null });
  later(1);
  await drain();
  later(1);
  const creation = google.interrupt;
  let searching = false;
  google.interrupt = async r => {
    if (r.method !== 'DELETE' || searching) return creation(r);
    searching = true;
    await search.wait;
    return googleError(404, 'notFound');
  };
  const removing = worker.tick();
  await expect.poll(() => searching).toBe(true);
  post.open();
  await creating;
  search.open();
  await removing;
  expect((await x.events())[0]).toMatchObject({ state: 'requested' });
  later(2);
  await drain();
  expect(states()).toEqual(['cancelled']);
  expect((await x.events()).map(e => e.state)).toEqual(['removed', 'removed']);
});

it('BM-07 · a cancellation accepted during the last check of the permission prevents the invitation', async () => {
  const x = await confirmed();
  const known = connections.of.bind(connections);
  let cancelled = false;
  const spy = vi.spyOn(connections, 'of').mockImplementation(async owner => {
    const readings = google.requests.filter(r => r.path.endsWith('/freeBusy')).length;
    // Both calendars were read for the search, and again just before the first invitation.
    if (readings === 4 && !cancelled) {
      cancelled = true;
      await x.cancel(0, { expectedVersion: 1, reason: null });
    }
    return known(owner);
  });
  try {
    await worker.tick();
  } finally {
    spy.mockRestore();
  }
  expect(cancelled).toBe(true);
  expect(creations()).toEqual([]);
  // Nothing was sent, so one search is enough.
  later(1);
  await drain();
  expect((await x.events()).map(e => e.state)).toEqual(['removed', 'removed']);
  expect(await x.stored()).toMatchObject({ state: 'cancelled', next_attempt_at: null });
});

/** Follows the exchange through each of its attempts until `until`. */
async function follow(x: Awaited<ReturnType<typeof confirmed>>, until: Date) {
  let attempts = 0;
  for (;;) {
    const { next_attempt_at: next } = await x.stored();
    if (!next || +(next as Date) > +until) return attempts;
    clock.now = new Date(Math.max(+clock.now, +(next as Date)));
    await drain();
    attempts++;
  }
}

it.each(['revocation', 'deadline'])('BM-07 · %s while marking the invitation blocks the POST', async change => {
  const x = await confirmed();
  if (change === 'deadline') {
    google.interrupt = r => isCreation(r) ? googleError(429, 'rateLimitExceeded') : undefined;
    await drain();
    google.requests.length = 0;
    clock.now = new Date(+at(24) - 1);
  }
  let blocking: Promise<unknown> | undefined;
  google.interrupt = async r => {
    if (!r.path.endsWith('/freeBusy') || blocking || google.requests.filter(q => q.path.endsWith('/freeBusy')).length < 4) return;
    const locked = gate();
    blocking = jobs.transaction(async db => {
      await db.$queryRaw`SELECT id FROM grupo2.sessions WHERE exchange_id=${x.id} FOR UPDATE`;
      locked.open();
      // The exchange is free, but recording the invitation is waiting for the session.
      await expect.poll(async () => (await jobs.transaction(other => other.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n
        FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%SET event_sent_at=coalesce%'`))[0]!.n).toBeGreaterThan(0);
      expect(creations()).toHaveLength(0);
      if (change === 'revocation') connections.set(x.people[0] + '-private', 'revoked');
      else clock.now = new Date(+at(24) + 1);
    });
    await locked.wait;
  };
  await worker.tick();
  expect(blocking).toBeDefined();
  await blocking;
  expect(creations()).toHaveLength(0);
  expect(await x.read()).toMatchObject({ state: change === 'deadline' ? 'cancelled' : 'confirmed' });
  const marked = await jobs.transaction(db => db.$queryRaw<unknown[]>`SELECT id FROM grupo2.sessions
    WHERE exchange_id=${x.id} AND event_sent_at IS NOT NULL`);
  expect(marked).toHaveLength(0);
});

it.each(['revocation', 'deadline'])('BM-07 · %s during the check for a recovered event stops the Meet PATCH', async change => {
  const x = await confirmed();
  // Google created the event but failed to generate the link. The worker lost the response.
  google.links = ['failure'];
  google.interrupt = r => isCreation(r) ? 'lose' : undefined;
  await worker.tick();
  expect(google.events.size).toBe(1);
  google.requests.length = 0;
  clock.now = new Date(+at(24) - 1);
  let blocking: Promise<unknown> | undefined;
  google.interrupt = async r => {
    if (!r.path.endsWith('/freeBusy') || blocking || google.requests.filter(q => q.path.endsWith('/freeBusy')).length < 4) return;
    const locked = gate();
    blocking = jobs.transaction(async db => {
      // Hold the final SELECT before the PATCH. A row lock alone cannot delay a plain SELECT.
      await db.$executeRaw`LOCK TABLE grupo2.exchanges IN ACCESS EXCLUSIVE MODE`;
      locked.open();
      await expect.poll(async () => (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_locks
        WHERE relation='grupo2.exchanges'::regclass AND NOT granted AND pid<>pg_backend_pid()`)[0]!.n).toBeGreaterThan(0);
      if (change === 'revocation') connections.set(x.people[0] + '-private', 'revoked');
      else clock.now = at(24);
    });
    await Promise.race([locked.wait, blocking]);
  };
  await worker.tick();
  expect(blocking).toBeDefined();
  await blocking;
  expect(google.requests.filter(r => r.method === 'PATCH')).toEqual([]);
  expect(creations()).toEqual([]);
  expect(await x.read()).toMatchObject({ state: change === 'deadline' ? 'cancelled' : 'confirmed' });
});

it('BM-07 · an invitation that Google applies after its real time limit and two searches is still removed', async () => {
  const x = await confirmed();
  const post = gate();
  google.interrupt = async r => { if (isCreation(r)) await post.wait; };
  const creating = worker.tick();
  await expect.poll(() => creations().length).toBe(1);
  await x.cancel(0, { expectedVersion: 1, reason: null });
  // The request ends on its own after five seconds.
  await creating;
  for (let i = 0; i < 3; i++) { later(1); await drain(); }
  expect(google.requests.filter(r => r.method === 'DELETE').length).toBeGreaterThanOrEqual(2);
  expect((await x.events()).map(e => e.state)).toEqual(['requested', 'removed']);
  post.open();
  await expect.poll(states).toEqual(['confirmed']);
  await follow(x, at(25));
  expect(states()).toEqual(['cancelled']);
  expect((await x.events()).map(e => e.state)).toEqual(['removed', 'removed']);
  expect(await x.stored()).toMatchObject({ next_attempt_at: null });
}, 15_000);

it('BM-07 · an invitation that nobody can confirm is searched for a day with long pauses and then reported', async () => {
  const x = await confirmed();
  google.interrupt = r => isCreation(r) ? 'lose' : undefined;
  await drain();
  google.events.clear();
  await x.cancel(0, { expectedVersion: 1, reason: null });
  const error = vi.spyOn(Logger, 'error').mockImplementation(() => undefined);
  expect(await follow(x, at(23))).toBeLessThan(14);
  expect(error).not.toHaveBeenCalled();
  await follow(x, at(30));
  expect(error.mock.calls.map(([text]) => text as string)).toEqual([`exchange=${x.id} calendar events must be removed by hand reason=UNCONFIRMED`]);
  error.mockRestore();
  expect((await x.events()).map(e => e.state)).toEqual(['remove_failed', 'removed']);
  expect(await x.stored()).toMatchObject({ next_attempt_at: null });
});

it.each([
  ['refuses it', googleError(429, 'rateLimitExceeded'), 'removed'],
  ['fails', googleError(503, 'backendError'), 'requested'],
])('BM-07 · an invitation is only in doubt if Google may have created it: %s', async (_name, answer, state) => {
  const x = await confirmed();
  google.interrupt = r => isCreation(r) ? answer : undefined;
  await drain();
  google.interrupt = () => undefined;
  await x.cancel(0, { expectedVersion: 1, reason: null });
  later(1);
  await drain();
  expect((await x.events())[0]!.state).toBe(state);
});

it('BM-07 · a refusal does not clear the doubt about an earlier invitation', async () => {
  const x = await confirmed();
  google.interrupt = r => isCreation(r) ? 'lose' : undefined;
  await drain();
  // Google has not applied the first one yet.
  google.events.clear();
  google.interrupt = r => isCreation(r) ? googleError(429, 'rateLimitExceeded') : undefined;
  later(1);
  await drain();
  expect(creations()).toHaveLength(2);
  await x.cancel(0, { expectedVersion: 1, reason: null });
  later(1);
  await drain();
  expect((await x.events()).map(e => e.state)).toEqual(['requested', 'removed']);
});

it('BM-07 · an invitation is removed although the process that asked for it stopped', async () => {
  const x = await confirmed();
  google.interrupt = r => isCreation(r) ? 'lose' : undefined;
  await drain();
  const [id, event] = [...google.events][0]!;
  await x.cancel(0, { expectedVersion: 1, reason: null });
  // Google applies the creation after the first search for it.
  google.events.clear();
  await drain();
  later(1);
  await drain();
  google.events.set(id, event);
  later(1);
  await drain();
  expect(states()).toEqual(['cancelled']);
  expect((await x.events()).map(e => e.state)).toEqual(['removed', 'removed']);
});

it('BM-07 · an event that appears while its removal is running is removed too', async () => {
  const x = await confirmed();
  const [post, removal] = [gate(), gate()];
  let deletions = 0;
  google.interrupt = async r => {
    if (isCreation(r)) await post.wait;
    if (r.method === 'DELETE' && ++deletions === 2) await removal.wait;
  };
  const creating = worker.tick();
  await expect.poll(() => creations().length).toBe(1);
  await x.cancel(0, { expectedVersion: 1, reason: null });
  later(1);
  const removing = worker.tick();
  await expect.poll(() => deletions).toBe(2);
  post.open();
  await creating;
  expect(states()).toEqual(['confirmed']);
  removal.open();
  await removing;
  await drain();
  expect(states()).toEqual(['cancelled']);
  later(1);
  await drain();
  expect((await x.events()).map(e => e.state)).toEqual(['removed', 'removed']);
  expect(await x.stored()).toMatchObject({ next_attempt_at: null });
});

it('BM-07 · a limit reached while reading calendars ends without invitations', async () => {
  const x = await confirmed();
  google.interrupt = r => isCreation(r) ? googleError(503, 'backendError') : undefined;
  await drain();
  google.requests.length = 0;
  clock.now = new Date(+at(24) - 1);
  google.interrupt = r => { if (r.path.endsWith('/freeBusy') && +clock.now < +at(24)) clock.now = new Date(+at(24) + 1); };
  await drain();
  expect(creations()).toEqual([]);
  expect(await x.read()).toMatchObject({ state: 'cancelled', cancelReason: 'scheduling_failed' });
});

it('BM-07 · a limit reached during the last invitation does not publish the exchange', async () => {
  const x = await confirmed();
  google.interrupt = r => isCreation(r) ? googleError(503, 'backendError') : undefined;
  await drain();
  clock.now = new Date(+at(24) - 1);
  google.requests.length = 0;
  google.interrupt = r => { if (isCreation(r) && creations().length === 2) clock.now = new Date(+at(24) + 1); };
  await drain();
  expect(await x.read()).toMatchObject({ state: 'cancelled', cancelReason: 'scheduling_failed' });
  later(1);
  await drain();
  expect(states()).toEqual(['cancelled', 'cancelled']);
});

it('BM-07 · a limit reached while waiting to publish does not schedule', async () => {
  const x = await confirmed();
  google.interrupt = r => isCreation(r) ? googleError(503, 'backendError') : undefined;
  await drain();
  clock.now = new Date(+at(24) - 1);
  google.requests.length = 0;
  let blocking: Promise<unknown> | undefined;
  google.interrupt = async r => {
    if (!r.path.endsWith('/freeBusy') || creations().length < 2 || blocking) return;
    // The last check still passes. Someone else holds the exchange until the limit is over.
    let locked = () => {};
    const ready = new Promise<void>(resolve => { locked = resolve; });
    blocking = jobs.transaction(async db => {
      await db.$queryRaw`SELECT id FROM grupo2.exchanges WHERE id=${x.id} FOR UPDATE`;
      locked();
      await expect.poll(async () => (await jobs.transaction(other => other.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n
        FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'`))[0]!.n).toBeGreaterThan(0);
      clock.now = new Date(+at(24) + 1);
    });
    await ready;
  };
  await worker.tick();
  expect(blocking).toBeDefined();
  await blocking;
  expect(await x.read()).toMatchObject({ state: 'cancelled', cancelReason: 'scheduling_failed' });
});

it('BM-07 · an event that someone moved is not taken for the session, and is removed at the limit', async () => {
  const x = await halfKnown();
  Object.assign([...google.events.values()][1]!, { start: { dateTime: at(97).toISOString() }, end: { dateTime: at(98).toISOString() } });
  await drain();
  expect(await x.read()).toMatchObject({ state: 'confirmed', sessions: [{ meetingUrl: null }, { meetingUrl: null }] });
  clock.now = at(24);
  await drain();
  later(1);
  await drain();
  expect(await x.read()).toMatchObject({ state: 'cancelled', cancelReason: 'scheduling_failed' });
  expect(states()).toEqual(['cancelled', 'cancelled']);
});

it('BM-07 · someone who cancels while Google limits the creation is never invited', async () => {
  const x = await confirmed();
  google.interrupt = async r => {
    if (!isCreation(r) || creations().length > 1) return;
    await x.cancel(0, { expectedVersion: 1, reason: null });
    return googleError(429, 'rateLimitExceeded');
  };
  await drain();
  expect(creations()).toHaveLength(1);
  expect(google.events.size).toBe(0);
});
