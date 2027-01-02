// Exercise the real ChronoStudy reader against API-06 fixtures. No network or user credentials.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { a04, now, student } from '../../contracts/fixtures.mjs';
import { tutoring } from '../../contracts/projections.mjs';

assert.ok(process.argv[2], 'Pass the compiled G3 chronostudy/boomerang-reader.js path');
const requireReader = process.argv[3] === '--require-reader';
assert.equal(process.argv.length, requireReader ? 4 : 3, 'Expected a reader path and optionally --require-reader');
const moduleUrl = pathToFileURL(process.argv[2]);
const { boomerangReader } = await import(moduleUrl.href);
const { previewTutoring } = await import(new URL('./boomerang.js', moduleUrl).href);

const sample = a04();
const { slots, lists, listHeaders } = sample;
const { from, to } = slots.data;
const personal = { start: '2026-12-14T16:00:00.000Z', end: '2026-12-14T16:30:00.000Z' };
const plan = { windows: [{ start: from, end: to }], busy: [personal], minimumMinutes: 25 };
const consent = new AbortController();
const grant = { ownerId: student, scope: 'boomerang:read', expiresAt: Date.now() + 60_000, signal: consent.signal };
const calls = [];
const reader = boomerangReader(grant, async (path, { signal }) => {
  signal.throwIfAborted();
  const url = new URL(path, 'https://example.invalid');
  const query = Object.fromEntries(url.searchParams);
  if (url.pathname === '/api/v1/boomerang/disponibilidad') {
    assert.deepEqual(query, { from: new Date(from).toISOString(), to: new Date(to).toISOString() });
    calls.push('disponibilidad');
    return Response.json(slots);
  }
  assert.equal(url.pathname, '/api/v1/boomerang/intercambios');
  const index = ['confirmed', 'scheduled'].indexOf(query.state);
  assert.ok(index >= 0);
  assert.deepEqual(query, { state: query.state, limit: '50' });
  calls.push(query.state);
  return Response.json(lists[index], { headers: listHeaders[index] });
});
const preview = stamp => previewTutoring(student, plan, reader, now, undefined, stamp);
const expected = () => [personal, ...tutoring(sample).sessions.map(s => s.interval)];
const before = expected();
const original = await preview();
assert.deepEqual(calls, ['disponibilidad', 'confirmed', 'scheduled']);
assert.deepEqual(original.busy, before);
assert.ok(original.stamp);
assert.deepEqual(await preview(original.stamp), original);
assert.ok(!JSON.stringify(original).includes('example.invalid/private'));

// Simulate the next snapshots after cancellation, not a write to Boomerang.
let previous = original;
for (const list of lists) {
  list.data.items = [];
  const version = lists[0] === list ? 'b' : 'c';
  for (const headers of listHeaders) headers['X-Occupancy-Version'] = version.repeat(64);
  await assert.rejects(preview(previous.stamp), { status: 409, code: 'RECONFIRM_TUTORING' });
  previous = await preview();
  assert.deepEqual(previous.busy, expected());
  assert.deepEqual(original.busy, before);
}
assert.deepEqual(previous.busy, [personal]);
console.log('A-04 · confirmed y scheduled, reconfirmación tras cada cancelación y conservación del compromiso personal');

// Even with no sessions left, conflicting versions must invalidate the selection.
// This probe does not check the headers on the reader's behalf.
if (requireReader) {
  const saved = listHeaders[1];
  listHeaders[1] = { 'X-Occupancy-Version': 'd'.repeat(64) };
  await assert.rejects(preview(previous.stamp), { status: 409, code: 'RECONFIRM_TUTORING' },
    'ChronoStudy must reject inconsistent versions even when both lists are empty');
  for (const headers of [{}, { 'X-Occupancy-Version': '' }, { 'X-Occupancy-Version': 'invalid' }]) {
    listHeaders[1] = headers;
    await assert.rejects(preview(), { status: 503, code: 'MANUAL_ENTRY_AVAILABLE' });
  }
  listHeaders[1] = saved;
  assert.deepEqual(await preview(previous.stamp), previous);
  console.log('A-04 · el lector comprueba la versión de ambas listas, incluso vacías');
} else {
  console.log('A-04 · ejemplos de G2. La aceptación del lector requiere --require-reader');
}

slots.meta.completeness = 'partial';
await assert.rejects(preview(), { status: 503, code: 'MANUAL_ENTRY_AVAILABLE' });
consent.abort();
const count = calls.length;
await assert.rejects(preview(), { status: 403, code: 'TUTORING_ACCESS_DENIED' });
assert.equal(calls.length, count);
console.log('A-04 · disponibilidad parcial y revocación, sin consultas reales a Boomerang');
