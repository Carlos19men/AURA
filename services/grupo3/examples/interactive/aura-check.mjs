import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openChat } from './aura-chat.mjs';
import { startApi } from './local.mjs';
import { sampleText } from './sample.js';

test('AURA chat sessions, confirmations and G3 HTTP operations', async (t) => {
  const chat = await openChat();
  t.after(() => chat.close());
  const g3 = await startApi(chat.platform);
  t.after(() => g3.close());
  const { db } = g3;
  const owner = await chat.student();
  const other = await chat.student();
  const plans = '/api/v1/chronostudy/planes';
  const audits = '/api/v1/veritas/auditorias';
  const at = (hours) => new Date((Math.floor(Date.now() / 60000) + hours * 60) * 60000).toISOString();
  const schedule = {
    source: 'manual',
    periodId: 'demo',
    asOf: at(0),
    minimumMinutes: 25,
    windows: [{ start: at(2), end: at(5) }],
    busy: [{ start: at(3), end: at(4) }],
    assessments: [
      {
        evaluationId: 'exam',
        topic: 'Grafos',
        dueAt: at(12),
        difficulty: 3,
        mastery: 2,
        weightPercent: 20,
      },
    ],
  };
  const create = { operation: 'chronostudy_create', body: schedule, key: randomUUID() };
  const review = {
    operation: 'veritas_audit',
    body: { documentId: randomUUID(), format: 'txt' },
    key: randomUUID(),
  };

  async function call(student, path, expected, action, authorization) {
    const service = path.startsWith('/api/v1/chronostudy/') ? 'chronostudy' : 'veritas';
    const scope = action ? action.operation.replace('_', ':') : service + ':read';
    const headers = { authorization: authorization ?? (await student.authorize(scope)) };
    if (action)
      Object.assign(headers, {
        'content-type': 'application/json',
        'idempotency-key': action.key,
        'x-confirmation-id': action.id,
      });
    const response = await fetch(g3.origin + path, {
      method: action ? 'POST' : 'GET',
      headers,
      body: JSON.stringify(action?.body),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    const body = await response.json();
    assert.equal(response.status, expected, path + ' received ' + response.status + ' ' + (body.code ?? ''));
    return body.data;
  }
  async function completed(student, path) {
    for (let attempt = 0; attempt < 10; attempt++) {
      await setTimeout(500);
      const result = await call(student, path, 200);
      if (result.status === 'succeeded') return result;
      assert.notEqual(result.status, 'failed');
    }
    assert.fail('The sample review did not finish within five seconds');
  }
  async function approve(action) {
    const id = await owner.prepare(action);
    await owner.decide(id, 'approve');
    return { ...action, id };
  }
  const counts = () => Promise.all([db.studyPlan.count(), db.review.count(), db.receipt.count()]);
  async function reject(path, action) {
    const before = await counts();
    const id = await owner.prepare(action);
    await call(owner, path, 403, { ...action, id });
    await owner.decide(id, 'reject');
    await call(owner, path, 403, { ...action, id });
    assert.deepEqual(await counts(), before);
  }

  await t.test('pending and rejected actions leave no G3 record', async () => {
    await reject(plans, create);
    await reject(audits, review);
    assert.deepEqual(await counts(), [0, 0, 0]);
  });
  const approved = await approve(create);
  await t.test('ownership and exact parameters are checked before consumption', async () => {
    await call(other, plans, 403, approved);
    await call(owner, plans, 403, { ...approved, body: { ...schedule, periodId: 'changed' } });
    assert.deepEqual(await counts(), [0, 0, 0]);
  });
  const plan = await call(owner, plans, 201, approved);
  const path = plans + '/' + plan.planId;
  await t.test('retries return the same plan and a new key cannot spend the approval', async () => {
    assert.deepEqual(await call(owner, plans, 201, approved), plan);
    await call(owner, plans, 403, { ...approved, key: randomUUID() });
    assert.deepEqual(await counts(), [1, 0, 1]);
  });
  await t.test('wrong audience, insufficient scope and another student cannot read the plan', async () => {
    await call(owner, path, 401, undefined, await owner.authorize('veritas:read'));
    await call(owner, path, 403, undefined, await owner.authorize('chronostudy:create'));
    await call(other, path, 404);
    assert.deepEqual(await call(owner, path, 200), plan);
  });
  await t.test('the original plan survives a rejected revision and a confirmed revision', async () => {
    const revision = {
      operation: 'chronostudy_revise',
      target: plan.planId,
      key: randomUUID(),
      body: { schedule, missedSessionIds: [plan.sessions[0].sessionId] },
    };
    const change = path + '/reajustes';
    await reject(change, revision);
    const action = await approve(revision);
    await call(owner, plans + '/' + randomUUID() + '/reajustes', 403, action);
    const revised = await call(owner, change, 201, action);
    assert.notEqual(revised.planId, plan.planId);
    assert.deepEqual(await call(owner, path, 200), plan);
    assert.deepEqual(await counts(), [2, 0, 2]);
  });
  const bytes = Buffer.from(sampleText);
  g3.uploads.set(review.body.documentId, { owner: owner.id, bytes });
  const approvedReview = await approve(review);
  const start = Date.now();
  const job = await call(owner, audits, 202, approvedReview);
  const status = job.statusUrl;
  await t.test('a review consumes one private upload, erases it and expires after seven days', async () => {
    assert.equal((await call(owner, audits, 202, approvedReview)).operationId, job.operationId);
    assert.deepEqual(await counts(), [2, 1, 3]);
    await call(other, status, 404);
    const result = await completed(owner, status);
    assert.match(result.claims[0], /40 %/);
    const issued = Date.parse(result.expiresAt) - 7 * 86400000;
    assert.ok(issued >= start && issued <= Date.now());
    assert.equal(g3.uploads.size, 0);
    assert.ok(bytes.every((byte) => byte === 0));
  });
  await t.test('private downloads require a fresh delegation and no second approval', async () => {
    const before = await chat.count();
    for (const [download, pattern] of [
      [path + '/calendario', /BEGIN:VCALENDAR/],
      [status + '/exportaciones/report', /Respaldo sin determinar/],
      [status + '/exportaciones/apa7', /Díaz/],
      [status + '/exportaciones/ieee', /Díaz/],
    ]) {
      await call(other, download, 404);
      assert.match((await call(owner, download, 200)).content, pattern);
    }
    assert.equal(await chat.count(), before);
    assert.deepEqual(await counts(), [2, 1, 3]);
  });
  await t.test('the student keeps the original PDF after Veritas erases its private copy', async () => {
    const original = await readFile(new URL('../../test/fixtures/review.pdf', import.meta.url));
    const { documentId } = await other.upload(
      new File([original], 'review.pdf', { type: 'application/pdf' }),
    );
    assert.ok(documentId);
    assert.equal((await owner.content(documentId)).status, 404);
    const source = await other.content(documentId);
    assert.equal(source.status, 200);
    assert.match(source.headers.get('cache-control'), /no-store/);
    const copy = Buffer.from(await source.arrayBuffer());
    assert.ok(copy.equals(original));
    const input = { operation: 'veritas_audit', key: randomUUID(), body: { documentId, format: 'pdf' } };
    const id = await other.prepare(input);
    await other.decide(id, 'approve');
    g3.uploads.set(documentId, { owner: other.id, bytes: copy });
    const pdf = await call(other, audits, 202, { ...input, id });
    const report = await completed(other, pdf.statusUrl);
    assert.equal(report.findings.length, 2);
    assert.ok(copy.every((byte) => byte === 0));
    assert.equal(g3.uploads.size, 0);
    await call(owner, pdf.statusUrl + '/exportaciones/report', 404);
    const preserved = await other.content(documentId);
    assert.equal(preserved.status, 200);
    assert.ok(Buffer.from(await preserved.arrayBuffer()).equals(original));
    await other.endSession();
    await other.deliverRevocation();
    assert.equal((await other.content(documentId)).status, 401);
    assert.deepEqual(await counts(), [2, 1, 3]);
  });
  await t.test('an expired result becomes unavailable before the retention sweep', async () => {
    await db.review.update({ where: { id: job.operationId }, data: { expiresAt: new Date(0) } });
    await call(owner, status, 404);
    await call(owner, status + '/exportaciones/report', 404);
    await db.purgeExpired();
    assert.equal(await db.review.count(), 0);
  });
  await t.test(
    'session revocation denies outstanding credentials and the simulated event purges G3',
    async () => {
      const token = await owner.authorize('chronostudy:read');
      await owner.endSession();
      await call(owner, path, 401, undefined, token);
      assert.deepEqual(await counts(), [2, 0, 3]);
      await owner.deliverRevocation();
      assert.deepEqual(await counts(), [0, 0, 0]);
    },
  );
});
