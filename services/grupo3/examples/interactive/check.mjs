import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { captured, publicationText, sampleText } from './sample.js';
import ICAL from 'ical.js';
import { start } from './server.mjs';
import { localDrafts } from './local.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const startTime = (time) => day(2) + 'T' + time + ':00-04:00';
const schedule = {
  source: 'manual',
  periodId: 'demo',
  asOf: new Date().toISOString(),
  minimumMinutes: 25,
  assessments: [
    {
      evaluationId: 'exam',
      topic: 'Teoría de grafos',
      difficulty: 3,
      mastery: 2,
      weightPercent: 20,
      dueAt: day(3) + 'T10:00:00-04:00',
    },
  ],
  windows: [{ start: startTime('08:00'), end: startTime('10:00') }],
  busy: [{ start: startTime('08:00'), end: startTime('08:30') }],
};

async function waitForReview(call, path) {
  for (let i = 0; i < 8; i++) {
    await setTimeout(500);
    const result = await call(path);
    if (['succeeded', 'failed'].includes(result.data.status)) return result;
  }
  assert.fail('Review did not finish within four seconds');
}

test('temporary drafts and linked readers expire even if cleanup is late', async (t) => {
  const { documents, uploads, refCheck } = localDrafts();
  const clock = t.mock.timers;
  clock.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const until = new Date(Date.now() + 600_000);
  const reader = {};
  const copy = Buffer.from('example');
  const pending = Buffer.from('queued');
  const short = Buffer.from('short');
  uploads.set('input', { owner: 'A', bytes: copy, audit: { stamp: 'stamp', reader } });
  uploads.set('second', { owner: 'B', bytes: pending });
  uploads.set('third', { owner: 'A', bytes: short });
  assert.equal(await documents.reserve('B', 'input', 'job', until), null);
  assert.equal(await documents.reserve('A', 'input', 'job', until), copy.length);
  assert.equal(
    await documents.reserve('B', 'second', 'other', new Date(Date.now() + 900_000)),
    pending.length,
  );
  assert.equal(await documents.reserve('A', 'third', 'short', new Date(Date.now() + 50)), short.length);
  await documents.release('B', 'job');
  clock.setTime(Date.now() + 50);
  assert.equal(await documents.read('A', 'short'), null);
  assert.ok(short.every((byte) => byte === 0));
  clock.setTime(until.getTime() - 1);
  assert.equal(await documents.read('B', 'job'), null);
  assert.equal((await documents.read('A', 'job')).toString(), 'example');
  assert.equal(refCheck.forStudent('A', 'stamp'), reader);
  assert.equal(refCheck.forStudent('B', 'stamp'), undefined);
  // Move the clock without running timer callbacks to simulate a delayed event loop.
  clock.setTime(until.getTime());
  assert.equal(refCheck.forStudent('A', 'stamp'), undefined);
  assert.equal(await documents.read('A', 'job'), null);
  assert.ok(copy.every((byte) => byte === 0));
  assert.equal(pending.toString(), 'queued');
  clock.tick(1);
  assert.ok(pending.every((byte) => byte === 0));
  assert.equal(await documents.read('B', 'other'), null);
});

test('interactive demo over loopback', async (t) => {
  const { origin, close } = await start(0);
  t.after(close);
  async function session() {
    const root = await fetch(origin);
    assert.equal(root.status, 200);
    assert.match(root.headers.get('set-cookie'), /HttpOnly.*SameSite=Strict/);
    assert.match(root.headers.get('content-security-policy'), /default-src 'self'/);
    const cookie = root.headers.get('set-cookie').split(';')[0];
    return async (path, body, expected = 200, headers = {}) => {
      const response = await fetch(origin + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { cookie, origin, 'content-type': 'application/json', ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
      assert.equal(response.status, expected, path);
      assert.match(response.headers.get('cache-control'), /no-store/);
      return response.json();
    };
  }
  const call = await session(),
    other = await session();
  await t.test('rejects foreign origins, unapproved operations and invalid schedules', async () => {
    await call('/preview', { schedule }, 403, { origin: 'https://example.org' });
    await call('/confirm/' + randomUUID(), {}, 403);
    await call('/preview', { schedule: { ...schedule, source: 'syncacademia' } }, 422);
    await call('/preview', { schedule: { ...schedule, minimumMinutes: 1 } }, 422);
    await call('/review/txt', 'anything', 400);
    await call('/review/txt', '', 422, { 'x-review-key': randomUUID() });
    await call('/server.mjs', undefined, 404);
    assert.deepEqual(await call('/history'), []);
  });
  await t.test('preview is read-only, retries are safe and revisions preserve the original', async () => {
    const preview = await call('/preview', { schedule });
    assert.equal(preview.data.effort[0].estimatedMinutes, 80);
    assert.equal(preview.data.sessions.length, 2);
    assert.deepEqual(await call('/history'), []);
    const path = '/confirm/' + preview.ticket;
    await other(path, {}, 403);
    const plan = (await call(path, {}, 201)).data;
    assert.equal((await call(path, {}, 201)).data.planId, plan.planId);
    assert.equal((await call('/history')).length, 1);
    const current = '/plan/' + plan.planId;
    await other(current, undefined, 404);
    const revision = {
      parentId: plan.planId,
      missedSessionIds: [plan.sessions[0].sessionId],
      schedule: { ...schedule, windows: [{ start: startTime('08:00'), end: startTime('09:30') }] },
    };
    await other('/preview', revision, 404);
    const change = await call('/preview', revision);
    assert.equal(change.data.effort[0].unscheduledMinutes, 30);
    const saved = await call('/confirm/' + change.ticket, {}, 201);
    assert.equal(saved.meta.completeness, 'partial');
    assert.equal(saved.data.effort[0].unscheduledMinutes, 30);
    const original = await call(current);
    assert.deepEqual(original.data, plan);
    assert.deepEqual(original.schedule, schedule);
    assert.equal((await call('/history')).length, 2);
    const file = await call(current + '/calendar');
    const events = new ICAL.Component(ICAL.parse(file.data.content)).getAllSubcomponents('vevent');
    assert.deepEqual(
      events.map((e) => new ICAL.Event(e).startDate.toJSDate().toISOString()),
      ['08:30', '09:20'].map((time) => new Date(startTime(time)).toISOString()),
    );
  });
  await t.test('keeps the two public notices distinct and omits the ambiguous editorial', async () => {
    const inspect = await session();
    assert.equal((await inspect('/health')).snapshot, captured);
    const job = await inspect('/review/txt', publicationText, 202, { 'x-review-key': randomUUID() });
    const path = '/review/' + job.data.operationId;
    const { data } = await waitForReview(inspect, path);
    assert.equal(data.status, 'succeeded');
    assert.deepEqual(
      data.findings.map((f) => [f.match, f.notice, f.recordUrl]),
      [
        ['matched', 'corrected', 'https://doi.org/10.1371/journal.pone.0307221'],
        ['matched', 'retracted', 'https://doi.org/10.1371/journal.pone.0298861'],
        ['ambiguous', 'unknown', null],
      ],
    );
    assert.ok(data.findings.every((f) => f.alternatives.length === 0));
    const report = (await inspect(path + '/report')).data.content;
    assert.match(report, /Corrección.*Retiro.*Varias candidatas/s);
    for (const style of ['apa7', 'ieee']) {
      const output = await inspect(path + '/' + style);
      assert.match(output.data.content, /Liu.*Wan.*0307221.*Wu.*0298861/s);
      assert.doesNotMatch(output.data.content, /Editorial|0316292|0310195/);
      assert.match(output.meta.warnings.join(' '), /omitidas.+1/);
      assert.match(output.meta.warnings.join(' '), /Corrección.*1.*Retiro.*2/);
    }
    await other(path + '/report', undefined, 404);
  });
  await t.test('one approved draft, private status and all three exports', async () => {
    const draft =
      'El repaso mejora la retención un 40 % [1].\nReferencias\n[1] Díaz, B. (2024). Memoria. 10.5555/first\n[2] Lara, P. (2024). Redes.';
    const headers = { 'x-review-key': randomUUID() };
    const post = () => call('/review/txt', draft, 202, headers);
    const job = await post();
    const id = job.data.operationId;
    assert.equal(job.data.status, 'queued');
    assert.equal((await post()).data.operationId, id);
    await call('/review/txt', 'Changed draft', 409, headers);
    const path = '/review/' + id;
    await other(path, undefined, 404);
    const report = await waitForReview(call, path);
    assert.equal(report.data.status, 'succeeded');
    assert.match(report.data.claims[0], /40 %/);
    assert.equal(report.data.findings[0].notice, 'corrected');
    const [comparison] = report.data.findings[0].alternatives;
    assert.equal(comparison?.title, 'Repaso y memoria a largo plazo');
    assert.match(comparison.reason, /2025.*2024/);
    assert.equal(report.data.findings[1].match, 'ambiguous');
    assert.deepEqual(report.data.findings[1].alternatives, []);
    const text = (await call(path + '/report')).data.content;
    const rule = report.meta.warnings.find((line) => line.startsWith('Respaldo sin determinar'));
    assert.match(rule, /cita.*obra.*ubicación.*pasaje.*contexto/);
    assert.ok(text.includes(rule));
    assert.ok(text.includes(comparison.title) && text.includes(comparison.reason));
    for (const style of ['apa7', 'ieee']) {
      const result = await call(path + '/' + style);
      assert.match(result.data.content, /Díaz/);
      assert.doesNotMatch(result.data.content, /Lara/);
      assert.ok(!result.data.content.includes(comparison.title));
      assert.match(result.meta.warnings.join(' '), /omitidas.+1/);
      await other(path + '/' + style, undefined, 404);
    }
    assert.deepEqual(await other('/history'), []);
  });
  await t.test(
    'distinguishes an empty bibliography, a missing record, a provider outage and an unreadable file',
    async () => {
      const cases = [
        ['txt', 'Contenido sin citas.', 'NO_CITATIONS'],
        ['txt', 'Referencias\n[1] 10.5555/unknown', 'not_found'],
        ['txt', 'Referencias\n[1] 10.5555/offline', 'REVIEW_UNAVAILABLE'],
        ['pdf', 'Unreadable', 'UNREADABLE_OR_OVERSIZED_DRAFT'],
      ];
      const inspect = await session();
      for (const [format, body, expected] of cases) {
        const response = await inspect('/review/' + format, body, 202, { 'x-review-key': randomUUID() });
        const path = '/review/' + response.data.operationId;
        const result = await waitForReview(inspect, path);
        if (expected === 'NO_CITATIONS') {
          assert.deepEqual(result.data.findings, []);
          assert.match(result.meta.warnings.join(' '), /No se detectaron citas/);
        } else if (expected === 'not_found') {
          assert.equal(result.data.findings[0].match, expected);
        } else {
          assert.equal(result.data.error?.code, expected);
          await inspect(path + '/report', undefined, 409);
        }
      }
    },
  );
  await t.test(
    'a sample booking only affects a confirmed version and can be omitted on revision',
    async () => {
      const learner = await session();
      const linked = await learner('/preview', { schedule, tutoring: true });
      assert.equal(linked.data.effort[0].unscheduledMinutes, 50);
      const plan = (await learner('/confirm/' + linked.ticket, {}, 201)).data;
      assert.deepEqual(plan.effort, linked.data.effort);
      const change = await learner('/preview', { parentId: plan.planId, schedule, missedSessionIds: [] });
      const child = (await learner('/confirm/' + change.ticket, {}, 201)).data;
      assert.equal(child.effort[0].unscheduledMinutes, 0);
      const parent = await learner('/plan/' + plan.planId);
      assert.equal(parent.tutoring, true);
      assert.deepEqual(parent.data, plan);
      assert.deepEqual(parent.schedule.busy, schedule.busy);
      assert.equal((await learner('/plan/' + child.planId)).tutoring, false);
    },
  );
  await t.test(
    'the example audit is bound to the approved sample and includes only its verified DOI',
    async () => {
      const learner = await session();
      const headers = { 'x-review-key': randomUUID(), 'x-example-audit': 'yes' };
      await learner('/review/txt', 'Unrelated draft', 403, headers);
      const job = await learner('/review/txt', sampleText, 202, headers);
      const path = '/review/' + job.data.operationId;
      const result = await waitForReview(learner, path);
      assert.equal(result.data.status, 'succeeded');
      assert.equal(result.meta.completeness, 'partial');
      assert.equal(result.data.findings.length, 1);
      assert.equal(result.data.findings[0].notice, 'corrected');
      assert.equal(result.refCheck, true);
      assert.match((await learner(path + '/apa7')).meta.warnings.join(' '), /omitidas.+2/);
      await other(path, undefined, 404);
    },
  );
});
