import { expect, it, vi } from 'vitest';
import { boomerangReader } from '../src/chronostudy/boomerang-reader.js';
import { previewTutoring } from '../src/chronostudy/boomerang.js';

const now = Date.parse('2026-12-28T10:00:00Z');
const at = (h: number) => new Date(now + h * 3600000).toISOString();
const slot = (start: number, end: number) => ({ start: at(start), end: at(end) });
const schedule = { windows: [slot(2, 6)], busy: [slot(3, 3.5)], minimumMinutes: 25 };
const zone = 'America/Caracas';
const root = '/api/v1/boomerang/';
const meta = () => ({ completeness: 'complete', warnings: [], missingFields: [] as string[] });
const interval = (start: number, end: number) => ({ startAt: at(start), endAt: at(end) });
function exchange(id: string, state = 'confirmed') {
  return {
    exchangeId: id,
    version: 2,
    state,
    sessions: [
      {
        sessionId: id + '-1',
        ...interval(3, 4),
        timeZone: zone,
        state: state === 'confirmed' ? 'proposed' : 'scheduled',
        meetingUrl: 'https://example.invalid/private',
        teacher: { displayName: 'Private name' },
        learner: { displayName: 'Other student' },
      },
    ],
  };
}
function page(items: ReturnType<typeof exchange>[], nextCursor: string | null = null) {
  return { data: { items, page: { nextCursor } }, meta: meta() };
}
function scenario() {
  const withdraw = new AbortController();
  const grant = {
    ownerId: 'owner',
    scope: 'boomerang:read' as const,
    expiresAt: Date.now() + 60_000,
    signal: withdraw.signal,
  };
  const slots = {
    data: {
      from: at(2),
      to: at(6),
      timeZone: zone,
      minMinutes: 60,
      windows: [interval(2, 5)],
      basis: { source: 'google_calendar_freebusy', readAt: at(0) },
    },
    meta: meta(),
  };
  const active = exchange('confirmed-id');
  const confirmed = page([active]);
  const scheduled = page([]);
  const get = vi.fn(async (path: string, _init: RequestInit): Promise<Response> => {
    if (path.startsWith(root + 'disponibilidad?')) return Response.json(slots);
    if (path.includes('state=confirmed')) return Response.json(confirmed);
    if (path.includes('state=scheduled')) return Response.json(scheduled);
    throw Error('Unexpected request');
  });
  const preview = (stamp?: string) =>
    previewTutoring('owner', schedule, boomerangReader(grant, get), now, undefined, stamp);
  return { preview, withdraw, get, slots, confirmed, active, scheduled, grant };
}

it('loads both exchange states and keeps only approved intervals and a revision fingerprint', async () => {
  const { preview, get } = scenario();
  const result = await preview();
  expect(result.study).toEqual([slot(2, 3), slot(4, 6)]);
  expect(result.suggestions).toEqual([slot(2, 3), slot(4, 5)]);
  expect(result.stamp).toMatch(/^[0-9a-f]{64}$/);
  const range = new URLSearchParams({ from: at(2), to: at(6) });
  expect(get.mock.calls.map(([path]) => path)).toEqual([
    root + 'disponibilidad?' + range,
    root + 'intercambios?state=confirmed&limit=50',
    root + 'intercambios?state=scheduled&limit=50',
  ]);
  for (const [, init] of get.mock.calls)
    expect(init).toMatchObject({ method: 'GET', redirect: 'error', cache: 'no-store' });
  expect(JSON.stringify([result, get.mock.calls])).not.toMatch(/owner|Private|invalid|teacher|confirmed-id/);
});

it('rereads before confirmation and preserves the original schedule when a session changes or disappears', async () => {
  const { preview, active, confirmed, slots } = scenario();
  const initial = await preview();
  active.version++;
  await expect(preview(initial.stamp)).rejects.toMatchObject({ status: 409, code: 'RECONFIRM_TUTORING' });
  const latest = await preview();
  confirmed.data.items = [];
  slots.data.windows = [];
  await expect(preview(latest.stamp)).rejects.toMatchObject({ status: 409 });
  const after = await preview();
  expect(after.study).toEqual([slot(2, 3), slot(3.5, 6)]);
  expect(after.suggestions).toEqual([]);
  expect(schedule.busy).toEqual([slot(3, 3.5)]);
});

it('follows opaque cursors and counts the same session once', async () => {
  const { preview, confirmed, get, active } = scenario();
  const expected = await preview();
  get.mockClear();
  const first = page([active], 'page + /');
  const transport = get.getMockImplementation()!;
  get.mockImplementation(async (path, init) =>
    path.includes('state=confirmed') && !path.includes('cursor=')
      ? Response.json(first)
      : transport(path, init),
  );
  expect(await preview(expected.stamp)).toEqual(expected);
  expect(get.mock.calls[2]?.[0]).toContain('cursor=page+%2B+%2F');
  confirmed.data.items[0] = { ...active, version: active.version + 1 };
  await expect(preview()).rejects.toMatchObject({ status: 503 });
});

it.each([
  'unavailable',
  'incomplete',
  'wrong range',
  'wrong zone',
  'missing state',
  'repeated cursor',
  'missing id',
  'reversed',
])('leaves the personal schedule intact on %s', async (fault) => {
  const { preview, slots, get, active, confirmed } = scenario();
  if (fault === 'unavailable') get.mockResolvedValueOnce(new Response(null, { status: 503 }));
  if (fault === 'incomplete') slots.meta.completeness = 'partial';
  if (fault === 'wrong range') slots.data.from = at(1);
  if (fault === 'wrong zone') slots.data.timeZone = 'UTC';
  if (fault === 'missing state') active.state = 'unknown';
  if (fault === 'repeated cursor') confirmed.data.page.nextCursor = 'same';
  if (fault === 'missing id') active.sessions[0]!.sessionId = '';
  if (fault === 'reversed') active.sessions[0]!.endAt = at(2);
  await expect(preview()).rejects.toMatchObject({ status: 503, code: 'MANUAL_ENTRY_AVAILABLE' });
  expect(schedule.busy).toEqual([slot(3, 3.5)]);
});

it.each(['other owner', 'expired', 'unbounded', 'withdrawn', 'wrong scope'])(
  'makes no request on %s',
  async (reason) => {
    const { preview, get, grant, withdraw } = scenario();
    if (reason === 'other owner') grant.ownerId = 'other';
    if (reason === 'expired') grant.expiresAt = Date.now();
    if (reason === 'unbounded') grant.expiresAt = Infinity;
    if (reason === 'withdrawn') withdraw.abort();
    if (reason === 'wrong scope') Object.assign(grant, { scope: 'refcheck:read' });
    await expect(preview()).rejects.toMatchObject({ status: 403 });
    expect(get).not.toHaveBeenCalled();
  },
);

it('makes no exchange request after permission is withdrawn', async () => {
  const { get, preview, slots, withdraw } = scenario();
  get.mockImplementationOnce(async () => {
    withdraw.abort();
    return Response.json(slots);
  });
  await expect(preview()).rejects.toMatchObject({ status: 403 });
  expect(get).toHaveBeenCalledTimes(1);
});

it('rejects conflicting revisions of one exchange even when the second session has a different ID', async () => {
  const { preview, confirmed, active } = scenario();
  const replacement = structuredClone(active);
  replacement.version++;
  replacement.sessions[0]!.sessionId = 'another-session';
  confirmed.data.items.push(replacement);
  await expect(preview()).rejects.toMatchObject({ status: 503 });
});

it.each(['cancelled', 'different session', 'different list'])(
  'rejects contradictory copies of the same exchange at one version (%s)',
  async (change) => {
    const { preview, confirmed, scheduled, active } = scenario();
    const other = structuredClone(active);
    if (change === 'cancelled') other.sessions[0]!.state = 'cancelled';
    else other.sessions[0]!.sessionId = 'replacement';
    if (change === 'different list') {
      other.state = 'scheduled';
      scheduled.data.items.push(other);
    } else confirmed.data.items.push(other);
    await expect(preview()).rejects.toMatchObject({ status: 503, code: 'MANUAL_ENTRY_AVAILABLE' });
  },
);

it('preserves the offsets supplied by Boomerang while comparing equivalent instants', async () => {
  const { grant, get, slots, preview } = scenario();
  const original = await preview();
  slots.data.windows = [{ startAt: '2026-12-28T08:00:00-04:00', endAt: '2026-12-28T11:00:00-04:00' }];
  const raw = await boomerangReader(grant, get)(
    'owner',
    'boomerang:read',
    { from: at(2), to: at(6) },
    new AbortController().signal,
  );
  expect(raw?.windows).toEqual([{ start: '2026-12-28T08:00:00-04:00', end: '2026-12-28T11:00:00-04:00' }]);
  expect(await preview(original.stamp)).toEqual(original);
});

it('accepts a reordering of the same availability windows and exchange pages', async () => {
  const { preview, slots, confirmed } = scenario();
  slots.data.windows = [interval(2, 3), interval(4, 5)];
  confirmed.data.items.push(exchange('second'));
  const expected = await preview();
  slots.data.windows.reverse();
  confirmed.data.items.reverse();
  expect(await preview(expected.stamp)).toEqual(expected);
});

it('keeps the same selection when an unrelated session outside the requested period changes', async () => {
  const { preview, scheduled } = scenario();
  const other = exchange('outside', 'scheduled');
  Object.assign(other.sessions[0]!, interval(8, 9));
  scheduled.data.items.push(other);
  const original = await preview();
  other.version++;
  expect(await preview(original.stamp)).toEqual(original);
});

it('refuses undated calendar data', async () => {
  const { preview, slots } = scenario();
  slots.data.basis.readAt = 'not a timestamp';
  await expect(preview()).rejects.toMatchObject({ status: 503 });
});

it('keeps the preview unchanged after a duplicate or cancelled session and checks remaining capacity', async () => {
  const { preview, active, scheduled } = scenario();
  const initial = await preview();
  const past = exchange('past', 'scheduled');
  past.sessions[0]!.state = 'cancelled';
  scheduled.data.items.push(past);
  expect(await preview(initial.stamp)).toEqual(initial);
  scheduled.data.items = [];
  active.sessions[0]!.state = 'not_held';
  expect((await preview()).study).toEqual([slot(2, 3), slot(3.5, 6)]);
});
