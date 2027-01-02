import { afterAll, beforeEach, expect, it } from 'vitest';
import { FREE_BUSY } from '../../src/boomerang/availability/adapters.js';
import { GoogleFreeBusy } from '../../src/boomerang/providers/freebusy.js';
import { GoogleMeetings } from '../../src/boomerang/providers/meetings.js';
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
const { clock, worker, exchange, close } = await startExchanges(builder => builder
  .overrideProvider(FREE_BUSY).useValue(freeBusy.read.bind(freeBusy)).overrideProvider(MEETINGS).useValue(meetings));
afterAll(async () => { await close(); await google.close(); });
beforeEach(() => {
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
  expect((await x.events()).map(e => e.state)).toEqual(['removed', 'removed']);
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
