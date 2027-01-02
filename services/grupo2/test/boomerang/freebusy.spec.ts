import { afterAll, beforeEach, expect, it } from 'vitest';
import { GoogleFreeBusy } from '../../src/boomerang/providers/freebusy.js';
import { FREE_BUSY_SCOPE, googleError, startGoogle } from './google-fake.js';

const google = await startGoogle();
afterAll(google.close);
beforeEach(() => {
  google.requests.length = 0;
  google.busy.clear();
  google.interrupt = () => undefined;
});
const now = new Date('2026-12-28T12:00:00Z');
const range = { from: '2026-12-28T08:00:00-04:00', to: '2027-01-11T12:00:00Z' };
const own = (owner: string) => Object.assign(google.access(owner, FREE_BUSY_SCOPE), { owner });
const reader = (access: unknown = own('student')) => new GoogleFreeBusy(() => Promise.resolve(access as ReturnType<typeof own>), () => now);
const read = (from = reader(), signal = AbortSignal.timeout(5000)) => from.read('student', range, signal);
const denied = { code: 'EXTERNAL_AUTHORIZATION_REQUIRED' };
const unavailable = { code: 'DEPENDENCY_UNAVAILABLE' };

it('BM-07 · asks once for the busy hours of the student and nothing else', async () => {
  google.busy.set('student', [{ start: '2026-12-29T13:00:00Z', end: '2026-12-29T14:00:00Z' }]);
  google.busy.set('other', [{ start: '2026-12-29T15:00:00Z', end: '2026-12-29T16:00:00Z' }]);
  await expect(read()).resolves.toEqual({
    readAt: now.toISOString(), busy: [{ startAt: '2026-12-29T13:00:00Z', endAt: '2026-12-29T14:00:00Z' }],
  });
  expect(google.requests).toEqual([{ method: 'POST', path: '/calendar/v3/freeBusy', query: {}, account: 'student',
    body: { timeMin: '2026-12-28T12:00:00.000Z', timeMax: '2027-01-11T12:00:00.000Z', items: [{ id: 'primary' }] } }]);
});

it('BM-07 · sends nothing without a current permission of the same student and only for free/busy', async () => {
  const revoked = own('student');
  revoked.revoke();
  for (const access of [null, own('other'), { ...own('student'), scope: 'https://www.googleapis.com/auth/calendar' },
    { ...own('student'), expiresAt: Date.now() - 1 }, { ...own('student'), expiresAt: NaN }, revoked]) {
    await expect(read(reader(access))).rejects.toMatchObject(denied);
  }
  expect(google.requests).toEqual([]);
});

it('BM-07 · tells a revoked permission from a provider that is down', async () => {
  for (const [status, reason, expected, calls] of [
    [401, 'authError', denied, 1], [403, 'insufficientPermissions', denied, 1],
    [403, 'quotaExceeded', unavailable, 1], [400, 'badRequest', unavailable, 1], [404, 'notFound', unavailable, 1],
    [403, 'rateLimitExceeded', unavailable, 3], [500, 'backendError', unavailable, 3],
  ] as const) {
    google.requests.length = 0;
    google.interrupt = () => googleError(status, reason);
    await expect(read(), reason).rejects.toMatchObject(expected);
    expect(google.requests, reason).toHaveLength(calls);
  }
});

it('BM-07 · repeats after a limit, an error or a lost answer, but not when Google asks for a long pause', async () => {
  for (const first of [googleError(429, 'rateLimitExceeded'), googleError(403, 'userRateLimitExceeded'), googleError(503, 'backendError'), 'lose'] as const) {
    google.requests.length = 0;
    google.interrupt = () => google.requests.length === 1 ? first : undefined;
    await expect(read()).resolves.toMatchObject({ busy: [] });
    expect(google.requests).toHaveLength(2);
  }
  google.requests.length = 0;
  google.interrupt = () => ({ ...googleError(429, 'rateLimitExceeded'), headers: { 'retry-after': '60' } });
  await expect(read()).rejects.toMatchObject(unavailable);
  expect(google.requests).toHaveLength(1);
});

it('BM-07 · a permission withdrawn while Google answers discards the answer', async () => {
  const access = own('student');
  google.interrupt = () => { access.revoke(); };
  await expect(read(reader(access))).rejects.toMatchObject(denied);
});

it('BM-07 · an unreadable calendar is never a free one', async () => {
  for (const primary of [undefined, {}, { busy: [], errors: [{ domain: 'global', reason: 'notFound' }] }, { busy: [{ start: 1 }] }]) {
    google.interrupt = () => ({ status: 200, body: { calendars: { primary } } });
    await expect(read()).rejects.toMatchObject(unavailable);
  }
});

it('BM-07 · stops waiting when the caller gives up, even if the transport does not', async () => {
  const stuck = { ...own('student'), send: () => new Promise<Response>(() => {}) };
  await expect(read(reader(stuck), AbortSignal.timeout(50))).rejects.toMatchObject(unavailable);
  const silent = new GoogleFreeBusy(() => new Promise(() => {}), () => now);
  await expect(read(silent, AbortSignal.timeout(50))).rejects.toMatchObject(unavailable);
});
