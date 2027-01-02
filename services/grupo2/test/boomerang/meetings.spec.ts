import { afterAll, beforeEach, expect, it } from 'vitest';
import { GoogleMeetings } from '../../src/boomerang/providers/meetings.js';
import type { Meeting } from '../../src/boomerang/scheduling/meetings.js';
import { EVENTS_SCOPE, FREE_BUSY_SCOPE, googleError, startGoogle } from './google-fake.js';

const google = await startGoogle();
afterAll(google.close);
beforeEach(() => {
  google.requests.length = 0;
  google.events.clear();
  google.links = [];
  google.interrupt = () => undefined;
});
const organizer = (scope = EVENTS_SCOPE) => Object.assign(google.access('organizer', scope), { calendarId: 'tutoring@group.calendar.example' });
const addresses = new Map<string, string | null>([['a', 'a@example.invalid'], ['b', 'b@example.invalid']]);
const meetings = new GoogleMeetings(() => Promise.resolve(organizer()), owner => Promise.resolve(addresses.get(owner) ?? null), [1, 1, 1]);
const meeting: Meeting = { sessionId: 's', eventId: 'g2abc', startAt: new Date('2026-12-31T12:00:00Z'), endAt: new Date('2026-12-31T13:00:00Z'),
  modality: 'online', campusId: null, attendees: ['a', 'b'] };
const onCampus: Meeting = { ...meeting, modality: 'in_person', campusId: 'campus-example-01' };
const signal = () => AbortSignal.timeout(10_000);
const allowed = () => Promise.resolve();
const turn = (check = allowed) => ({ signal: signal(), check });
const methods = () => google.requests.map(r => r.method);
const unavailable = { code: 'DEPENDENCY_UNAVAILABLE' };
const link = 'https://meet.example.invalid/g2abc';

it('BM-07 · creates a private event with its own Meet link and invites both members', async () => {
  await expect(meetings.create(meeting, turn())).resolves.toEqual({ link });
  const [{ body, ...request }] = google.requests as [typeof google.requests[number]];
  expect(request).toEqual({ method: 'POST', account: 'organizer', path: '/calendar/v3/calendars/tutoring%40group.calendar.example/events',
    query: { conferenceDataVersion: '1', sendUpdates: 'all' } });
  expect(body).toEqual({
    id: 'g2abc', summary: 'Tutoría de Boomerang', visibility: 'private', guestsCanInviteOthers: false,
    attendees: [{ email: 'a@example.invalid' }, { email: 'b@example.invalid' }],
    start: { dateTime: '2026-12-31T12:00:00.000Z', timeZone: 'America/Caracas' }, end: { dateTime: '2026-12-31T13:00:00.000Z', timeZone: 'America/Caracas' },
    conferenceData: { createRequest: { requestId: expect.stringMatching(/^[\w-]{36}$/) as string, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
  });
});

it('BM-07 · shows the campus of a session in person without promising a room or asking for a link', async () => {
  await expect(meetings.create(onCampus, turn())).resolves.toEqual({ link: null });
  expect(google.requests).toHaveLength(1);
  expect(google.requests[0]!.body).toMatchObject({ location: 'campus-example-01', description: 'La sede no implica una reserva de aula.' });
  expect(google.requests[0]!.body).not.toHaveProperty('conferenceData');
});

it('BM-07 · looks for the event after losing the answer and never repeats the creation blindly', async () => {
  for (const failure of ['lose', googleError(503, 'backendError')] as const) {
    google.requests.length = 0;
    google.interrupt = () => failure;
    await expect(meetings.create(meeting, turn())).rejects.toMatchObject(unavailable);
    expect(methods()).toEqual(['POST']);
  }
  google.interrupt = () => undefined;
  await expect(meetings.find(meeting, turn())).resolves.toEqual({ link });
  // If the search was too early, the identifier still prevents a second event.
  await expect(meetings.create(meeting, turn())).resolves.toEqual({ link });
  expect(google.events.size).toBe(1);
});

it('BM-07 · a limit ends the creation, so that the worker checks again before repeating it', async () => {
  google.interrupt = () => google.requests.length === 1 ? googleError(403, 'rateLimitExceeded') : undefined;
  await expect(meetings.create(meeting, turn())).rejects.toMatchObject(unavailable);
  expect(methods()).toEqual(['POST']);
});

it('BM-07 · asks for permission right before each change, and a refusal changes nothing', async () => {
  const refused = () => Promise.reject(new Error('no longer allowed'));
  await expect(meetings.create(meeting, turn(refused))).rejects.toThrow('no longer allowed');
  expect(google.requests).toEqual([]);
  google.links = ['failure'];
  let checks = 0;
  await expect(meetings.create(meeting, turn(() => ++checks === 1 ? allowed() : refused()))).resolves.toEqual({ link: null });
  expect(methods()).toEqual(['POST']);
});

it.each([
  ['moved', { start: { dateTime: '2027-01-01T12:00:00Z' }, end: { dateTime: '2027-01-01T13:00:00Z' } }],
  ['shortened', { end: { dateTime: '2026-12-31T12:30:00Z' } }],
  ['left without a member', { attendees: [{ email: 'a@example.invalid' }] }],
  ['shared with someone else', { attendees: [{ email: 'a@example.invalid' }, { email: 'b@example.invalid' }, { email: 'c@example.invalid' }] }],
])('BM-07 · an event that was %s is not the session, found or repeated', async (_name, change) => {
  await meetings.create(meeting, turn());
  Object.assign(google.events.get('g2abc')!, change);
  await expect(meetings.find(meeting, turn())).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  await expect(meetings.create(meeting, turn())).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
});

it('BM-07 · the same hour and people match however Google writes them', async () => {
  await meetings.create(meeting, turn());
  Object.assign(google.events.get('g2abc')!, { start: { dateTime: '2026-12-31T08:00:00-04:00' },
    attendees: [{ email: 'B@example.invalid', responseStatus: 'declined' }, { email: 'a@example.invalid' }, { email: 'tutoring@example.invalid', organizer: true }] });
  await expect(meetings.find(meeting, turn())).resolves.toEqual({ link });
});

it('BM-07 · an event cancelled while its link was pending does not show that link', async () => {
  google.links = ['pending'];
  google.interrupt = () => {
    if (google.requests.at(-1)!.method !== 'GET') return;
    return { status: 200, body: { ...google.events.get('g2abc'), status: 'cancelled', conferenceData: { entryPoints: [{ entryPointType: 'video', uri: link }] } } };
  };
  await expect(meetings.create(meeting, turn())).resolves.toEqual({ link: null });
});

it('BM-07 · waits for a link in progress and asks again with a new identifier if it failed', async () => {
  google.links = ['pending'];
  await expect(meetings.create(meeting, turn())).resolves.toEqual({ link });
  google.events.clear();
  google.requests.length = 0;
  google.links = ['failure'];
  await expect(meetings.create(meeting, turn())).resolves.toMatchObject({ link: expect.stringContaining('https://') as string });
  expect(methods()).toEqual(['POST', 'PATCH']);
  const ids = google.requests.map(r => JSON.stringify(r.body.conferenceData));
  expect(ids[0]).not.toBe(ids[1]);
});

it('BM-07 · an event without a link exists but is not ready', async () => {
  google.links = Array<'failure'>(9).fill('failure');
  await expect(meetings.create(meeting, turn())).resolves.toEqual({ link: null });
  google.links = [];
  await expect(meetings.find(meeting, turn())).resolves.toMatchObject({ link: expect.stringContaining('https://') as string });
  google.interrupt = () => google.requests.at(-1)!.method === 'GET' ? undefined : googleError(500, 'backendError');
  google.events.get('g2abc')!.conferenceData = undefined;
  await expect(meetings.find(meeting, turn())).resolves.toEqual({ link: null });
});

it('BM-07 · removes an event once, whether it exists, was deleted or was never created', async () => {
  await expect(meetings.remove('g2abc', signal())).resolves.toBe('missing');
  await meetings.create(onCampus, turn());
  google.interrupt = () => google.requests.at(-1)!.method === 'DELETE' && google.requests.filter(r => r.method === 'DELETE').length === 2 ? 'lose' : undefined;
  await expect(meetings.remove('g2abc', signal())).resolves.toBe('removed');
  expect(google.events.get('g2abc')).toMatchObject({ status: 'cancelled' });
  expect(google.requests.at(-1)).toMatchObject({ query: { sendUpdates: 'all' } });
  // Google does not free the identifier of a deleted event.
  await expect(meetings.find(onCampus, turn())).rejects.toMatchObject(unavailable);
  await expect(meetings.create(onCampus, turn())).rejects.toMatchObject(unavailable);
  google.interrupt = () => googleError(500, 'backendError');
  await expect(meetings.remove('g2abc', signal())).rejects.toMatchObject(unavailable);
});

it('BM-07 · only the organizer writes, and nobody is invited without both addresses', async () => {
  for (const access of [null, organizer(FREE_BUSY_SCOPE), { ...organizer(), expiresAt: 0 }]) {
    const own = new GoogleMeetings(() => Promise.resolve(access), () => Promise.resolve('a@example.invalid'));
    await expect(own.find(meeting, turn())).rejects.toMatchObject({ code: 'EXTERNAL_AUTHORIZATION_REQUIRED' });
  }
  for (const attendees of [['a', 'unknown']]) {
    await expect(meetings.create({ ...meeting, attendees }, turn())).rejects.toMatchObject(unavailable);
  }
  const broken = new GoogleMeetings(() => Promise.resolve(organizer()), () => Promise.resolve('not an address'));
  await expect(broken.create(meeting, turn())).rejects.toMatchObject(unavailable);
  expect(google.requests).toEqual([]);
});

it('BM-07 · a calendar that cannot be opened is not proof that the event is gone', async () => {
  google.interrupt = () => googleError(404, 'notFound');
  await expect(meetings.remove('g2abc', signal())).rejects.toMatchObject(unavailable);
  expect(google.requests.at(-1)).toMatchObject({ method: 'GET', query: { maxResults: '1', fields: 'kind' } });
});
