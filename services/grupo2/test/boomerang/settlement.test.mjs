import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { settleFor } from '../../dist/boomerang/settlement/settle.js';

const spec = JSON.parse(readFileSync(new URL('../../../../contracts/grupo2/boomerang.openapi.json', import.meta.url), 'utf8'));
const ajv = addFormats(new Ajv2020({ strict: false }));
const valid = name => ajv.compile({ components: spec.components, $ref: '#/components/schemas/' + name });
const balance = valid('Balance'), account = valid('PointsAccount'), entry = valid('PointsEntry');
const rules = spec.paths['/api/v1/boomerang/puntos'].get.responses[200].content['application/json'].example.data.rules;
const now = '2026-12-15T12:00:00Z';
const deadline = '2026-12-21T15:45:00Z';
const confirm = { actorId: 'B', held: true, rating: 4, recordedAt: '2026-12-14T16:00:00Z' };
const negative = { actorId: 'A', held: false, rating: null, recordedAt: '2026-12-14T17:00:00Z' };
const session = {
  sessionId: 's1', state: 'completed', teacher: { participantId: 'A' }, learner: { participantId: 'B' },
  startAt: '2026-12-14T11:00:00-04:00', endAt: '2026-12-14T11:45:00-04:00', reports: [confirm],
};

test('BM-08 · 45 minutes each, no automatic points, one teaching credit in explicit simulation', () => {
  const teacher = settleFor('A', [session], now);
  assert.equal(teacher.simulation, null);
  assert.ok(balance(teacher.balance));
  assert.deepEqual(teacher.balance, { hoursTaught: 0.75, hoursReceived: 0, balanceHours: 0.75,
    completedSessions: 1, reputation: { average: null, ratingsCount: 1 }, asOf: now });
  const learner = settleFor('B', [session], now, rules);
  assert.equal(learner.balance.hoursReceived, 0.75);
  assert.equal(learner.balance.balanceHours, -0.75);
  assert.equal(learner.balance.reputation.ratingsCount, 0);
  assert.equal(learner.simulation.account.balance, 0);
  const first = settleFor('A', [session], now, rules);
  assert.deepEqual(first, settleFor('A', [session, session], now, rules));
  assert.equal(first.simulation.entries.length, 1);
  assert.ok(account(first.simulation.account));
  assert.ok(entry(first.simulation.entries[0]));
  assert.equal(first.simulation.account.balance, 45 * rules.pointsPerTaughtMinute);
});

test('BM-08 · later not-held report cancels the projected credit and both balances without a debit', () => {
  const updated = { ...session, reports: [confirm, negative] };
  for (const id of ['A', 'B']) {
    const empty = settleFor(id, [], now, rules);
    for (const sessions of [[updated], [session, updated], [updated, session],
      [{ ...session, state: 'cancelled' }], [{ ...session, state: 'not_held' }]]) {
      assert.deepEqual(settleFor(id, sessions, now, rules), empty);
    }
  }
});

test('BM-08 · only the learner can trigger early credit, otherwise wait for the seven-day window', () => {
  for (const reports of [[], [{ ...confirm, actorId: 'A' }]]) {
    const sessions = [{ ...session, reports }];
    assert.equal(settleFor('A', sessions, now, rules).simulation.entries.length, 0);
    const { entries } = settleFor('A', sessions, deadline, rules).simulation;
    assert.equal(entries.length, 1);
    assert.equal(Date.parse(entries[0].occurredAt), Date.parse(deadline));
  }
});

test('BM-08 · enforce participant, one rating, score, time and explicit versioned simulation rules', () => {
  const rate = reports => settleFor('A', [{ ...session, reports }], now);
  const rejects = (reports, code) => assert.throws(() => rate(reports), { code });
  rejects([{ ...confirm, actorId: 'C' }], 'ACCESS_DENIED');
  rejects([confirm, { ...confirm, rating: 5 }], 'STATE_CONFLICT');
  for (const rating of [0, 6, 2.5, null]) rejects([{ ...confirm, rating }], 'INVALID_OR_INSUFFICIENT_INPUT');
  rejects([{ ...negative, rating: 1 }], 'INVALID_OR_INSUFFICIENT_INPUT');
  rejects([{ ...confirm, recordedAt: session.startAt }], 'STATE_CONFLICT');
  const late = { ...session, reports: [{ ...confirm, recordedAt: deadline }] };
  assert.throws(() => settleFor('A', [late], deadline), { code: 'STATE_CONFLICT' });
  for (const bad of [{ rulesVersion: '' }, { pointsPerTaughtMinute: -1 }, { pointsPerMaterialContribution: 1 }]) {
    assert.throws(() => settleFor('A', [session], now, { ...rules, ...bad }), { code: 'INVALID_OR_INSUFFICIENT_INPUT' });
  }
});

test('BM-08 · reveal reputation after three ratings and reconcile ledger in descending date order', () => {
  const sessions = [3, 4, 5].map((rating, i) => ({ ...session, sessionId: 'session-' + i,
    reports: [{ ...confirm, rating, recordedAt: '2026-12-14T1' + (6 + i) + ':00:00Z' }] }));
  assert.equal(settleFor('A', sessions.slice(0, 2), now).balance.reputation.average, null);
  const result = settleFor('A', sessions, now, rules);
  assert.deepEqual(result.balance.reputation, { average: 4, ratingsCount: 3 });
  const { entries, account } = result.simulation;
  assert.deepEqual(entries.map(e => e.source.id), ['session-2', 'session-1', 'session-0']);
  assert.equal(new Set(entries.map(e => e.entryId)).size, 3);
  assert.equal(account.balance, entries.reduce((sum, e) => sum + e.points, 0));
  assert.equal(account.balance, account.earnedTotal);
});
