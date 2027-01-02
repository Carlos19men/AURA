import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { availabilityReader, freeBusyReader } from '../../dist/boomerang/availability/adapters.js';
import { AvailabilityReader } from '../../dist/boomerang/availability/reader.js';
import { ProblemException } from '../../dist/shared/problem.js';

const spec = JSON.parse(readFileSync(new URL('../../../../contracts/grupo2/boomerang.openapi.json', import.meta.url), 'utf8'));
const ajv = new Ajv2020({ strict: false });
addFormats(ajv);
const validate = ajv.compile({ components: spec.components, $ref: '#/components/schemas/Availability' });
const at = hm => '2026-12-14T' + hm + ':00-04:00';
const slot = (start, end) => ({ startAt: at(start), endAt: at(end) });
const range = { from: at('08:00'), to: at('11:00') };
const calendar = { state: 'connected', scope: 'freebusy_readonly' };
const prefs = { modalities: ['in_person'], campusIds: ['A'], sessionMinutes: 45 };
const reading = { readAt: at('07:30'), busy: [slot('09:00', '10:15')] };

test('BM-02 · only local mode uses the synthetic hours and busy slots, including across midnight', async () => {
  const profiles = { forAvailability: async (owner, signal) => {
    assert.equal(owner, 'self');
    assert.equal(signal.aborted, false);
    return { calendar, preferences: { ...prefs, campusIds: ['campus-example-01'] } };
  } };
  const clock = () => new Date(at('07:30'));
  const started = mode => availabilityReader({ mode }, profiles, clock, freeBusyReader({ mode }, clock));
  const integrated = started('integrated');
  await assert.rejects(integrated.read('self', range), { code: 'DEPENDENCY_UNAVAILABLE' });
  const local = started('local');
  const result = await local.read('self', { from: at('10:15'), to: '2026-12-15T13:00:00Z' });
  assert.ok(validate(result), JSON.stringify(validate.errors));
  assert.deepEqual(result.windows, [
    slot('10:15', '11:00'), { startAt: '2026-12-15T08:00:00-04:00', endAt: '2026-12-15T09:00:00-04:00' },
  ]);
  assert.equal(result.basis.readAt, at('07:30'));
});

function reader(preferences = prefs, overrides = {}) {
  return new AvailabilityReader({
    clock: () => new Date(at('07:30')),
    profile: async () => ({ calendar, preferences }),
    hours: async () => ({ campuses: new Map([['A', [slot('08:00', '11:00')]]]) }),
    freeBusy: async () => reading,
    ...overrides,
  });
}

test('BM-02 · 08–11 with 09–10:15 busy gives two 45-minute options and one 60-minute option', async () => {
  for (const sessionMinutes of [45, 60]) {
    const response = await reader({ ...prefs, sessionMinutes }).read('self', range);
    assert.ok(validate(response), JSON.stringify(validate.errors));
    const windows = [slot('08:00', '09:00')];
    if (sessionMinutes === 45) windows.push(slot('10:15', '11:00'));
    assert.deepEqual(response, {
      ...range, timeZone: 'America/Caracas', minMinutes: sessionMinutes, windows,
      basis: { source: 'google_calendar_freebusy', readAt: reading.readAt },
    });
  }
});

test('BM-02 · clips and merges unordered, adjacent and overlapping busy slots by instant and discloses no event data', async () => {
  const api = reader(prefs, {
    freeBusy: async (subject, query) => {
      assert.equal(subject, 'self');
      assert.deepEqual(query, range);
      return {
        ...reading, busy: [
          slot('11:00', '12:00'), slot('10:00', '10:16'), slot('09:15', '10:00'),
          { startAt: '2026-12-14T13:00:00Z', endAt: at('09:40'), title: 'private' },
          slot('07:30', '08:15'), slot('07:00', '08:00'),
        ],
      };
    },
  });
  const result = await api.read('self', { ...range, participantId: 'other' });
  assert.deepEqual(result.windows, [slot('08:15', '09:00')]); // 10:16–11:00 lasts only 44 minutes.
  assert.ok(!JSON.stringify(result).includes('private'));
});

test('BM-02 · closed or fully occupied is a valid empty result, missing campus or online schedule is unavailable', async () => {
  const online = { ...prefs, modalities: ['online'], campusIds: [] };
  const api = reader(online, { hours: async () => ({ online: [] }) });
  assert.deepEqual((await api.read('self', range)).windows, []);
  const full = reader(prefs, { freeBusy: async () => ({ ...reading, busy: [slot('07:00', '13:00')] }) });
  assert.deepEqual((await full.read('self', range)).windows, []);
  for (const profile of [online, { ...prefs, campusIds: ['missing'] }]) {
    await assert.rejects(reader(profile).read('self', range), { code: 'DEPENDENCY_UNAVAILABLE' });
  }
});

test('BM-02 · a session cannot span two campuses or bridge online hours', async () => {
  const both = { ...prefs, campusIds: ['A', 'B'], modalities: ['online', 'in_person'] };
  const api = reader(both, {
    hours: async () => ({
      campuses: new Map([['A', [slot('08:00', '08:30')]], ['B', [slot('08:30', '09:00')]]]),
      online: [slot('10:00', '10:30'), slot('10:30', '11:00')],
    }),
  });
  assert.deepEqual((await api.read('self', range)).windows, [slot('10:15', '11:00')]);
});

test('BM-02 · Caracas midnight and 14-day boundaries, offsets, date validity, no provider call on bad input', async () => {
  let reads = 0;
  const api = reader(prefs, { freeBusy: async () => { reads++; return reading; } });
  const from = '2026-12-14T04:00:00Z';
  const to = '2026-12-28T04:00:00Z';
  const result = await api.read('self', { from, to });
  assert.equal(result.from, at('00:00'));
  assert.equal(result.to, '2026-12-28T00:00:00-04:00');
  for (const input of [
    { from, to: '2026-12-28T04:00:00.001Z' }, { from, to: at('00:00') },
    { from: '2026-12-14T03:59:59Z', to: range.to }, { from: range.to, to: range.from },
    { from: '0999-12-14T08:00:00Z', to: '0999-12-14T11:00:00Z' },
    { from: '2026-12-14T08:00:00', to }, { from: '2027-02-29T08:00:00Z', to: '2027-03-02T08:00:00Z' },
  ]) await assert.rejects(api.read('self', input), { code: 'INVALID_OR_INSUFFICIENT_INPUT' });
  assert.equal(reads, 1);
});

test('BM-02 · missing profile, revoked scope, invalid data and provider failures stay distinct', async () => {
  for (const [profile, code] of [
    [null, 'RESOURCE_NOT_FOUND'],
    ...['not_connected', 'revoked'].map(state => [{ calendar: { state } }, 'EXTERNAL_AUTHORIZATION_REQUIRED']),
    [{ calendar: { ...calendar, scope: null } }, 'EXTERNAL_AUTHORIZATION_REQUIRED'],
    [{ calendar: { state: 'error' } }, 'DEPENDENCY_UNAVAILABLE'],
  ]) {
    await assert.rejects(reader(prefs, { profile: async () => profile }).read('self', range), { code });
  }
  for (const freeBusy of [
    async () => { throw new Error('provider details'); },
    async () => ({ ...reading, busy: [slot('08:45', '08:10')] }),
    async () => ({ readAt: 'invalid', busy: [] }),
  ]) await assert.rejects(reader(prefs, { freeBusy }).read('self', range), { code: 'DEPENDENCY_UNAVAILABLE' });
  const denied = async () => { throw new ProblemException('EXTERNAL_AUTHORIZATION_REQUIRED'); };
  await assert.rejects(reader(prefs, { freeBusy: denied }).read('self', range), { code: 'EXTERNAL_AUTHORIZATION_REQUIRED' });
});

test('BM-02 · 5 s total deadline aborts a stalled provider', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let started;
  const begun = new Promise(resolve => { started = resolve; });
  const api = reader(prefs, { freeBusy: async (_, __, signal) => {
    started(signal);
    return new Promise(() => {});
  } });
  const result = assert.rejects(api.read('self', range), { code: 'PROCESSING_DEADLINE_EXCEEDED' });
  const signal = await begun;
  t.mock.timers.tick(4999);
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(1);
  await result;
  assert.equal(signal.aborted, true);
});

test('BM-02 · sliding 10/min per verified identity and no cached free/busy', async () => {
  let calls = 0;
  let now = Date.parse(at('07:30'));
  const api = reader(prefs, { clock: () => new Date(now), freeBusy: async () => { calls++; return reading; } });
  for (let i = 0; i < 10; i++) await api.read('self', range);
  now += 59_999;
  await assert.rejects(api.read('self', range), { code: 'RATE_LIMITED', options: { retryAfterSeconds: 1 } });
  await api.read('other', range);
  now++;
  await api.read('self', range);
  assert.equal(calls, 12);
});
