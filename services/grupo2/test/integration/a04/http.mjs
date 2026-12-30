// Real G2 exchange reads over loopback. Only availability, identity and BM-05 transitions are simulated.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../../dist/app.module.js';
import { Jobs } from '../../../dist/operations/jobs.js';
import { LOCAL_TOKEN, loadConfig } from '../../../dist/shared/config.js';
import { configureHttp, HTTP_OPTIONS } from '../../../dist/shared/shared.module.js';
import { a04, now } from '../../contracts/fixtures.mjs';
import { tutoring } from '../../contracts/projections.mjs';

const database = process.env.G2_TEST_DATABASE_URL;
assert.ok(database && new URL(database).pathname.endsWith('_test') &&
  new URL(database).searchParams.get('schema') === 'grupo2', 'Use a disposable _test database with schema=grupo2');
assert.ok(process.argv[2], 'Pass the compiled G3 chronostudy/boomerang-reader.js path');
const moduleUrl = pathToFileURL(process.argv[2]);
const { boomerangReader } = await import(moduleUrl.href);
const { previewTutoring } = await import(new URL('./boomerang.js', moduleUrl).href);
const sample = a04();
const { slots, lists } = sample;
const { from, to } = slots.data;
const ownerId = 'a04-' + randomUUID();
const member = randomUUID();
const round = randomUUID();
const scope = 'boomerang:read';
const config = loadConfig({ GRUPO2_MODE: 'local', DATABASE_URL: database });
const app = await NestFactory.create(AppModule.register(config), { ...HTTP_OPTIONS, logger: false, abortOnError: false });
const jobs = app.get(Jobs);

function bearer() {
  const iat = Math.floor(Date.now() / 1000);
  const claims = { iss: LOCAL_TOKEN.issuer, azp: LOCAL_TOKEN.issuer, sub: ownerId, aud: 'g2.boomerang',
    role: 'USER', scope, iat, exp: iat + 90, jti: randomUUID() };
  const input = [{ alg: 'HS256', typ: 'JWT' }, claims].map(x => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');
  return 'Bearer ' + input + '.' + createHmac('sha256', LOCAL_TOKEN.secret).update(input).digest('base64url');
}

async function seed(db) {
  const pending = await db.$queryRaw`SELECT id FROM grupo2.jobs WHERE status IN ('queued','processing') LIMIT 1`;
  assert.equal(pending.length, 0, 'Use an isolated database without pending jobs or competing workers');
  const created = new Date(now);
  const deadline = new Date(now + 86_400_000);
  await db.$executeRaw`INSERT INTO grupo2.profiles
    (owner,participant_id,version,state,role,modalities,campus_ids,session_minutes,max_exchanges_per_week,created,updated)
    VALUES (${ownerId},${member},1,'active','exchange',ARRAY['online'],ARRAY[]::text[],60,2,${created},${created})`;
  await db.$executeRaw`INSERT INTO grupo2.rounds
    (id,state,version,scheduled_at,started_at,completed_at,horizon_from,horizon_to,response_deadline)
    VALUES (${round},'completed',1,${created},${created},${created},${new Date(from)},${new Date(to)},${deadline})`;
  for (const list of lists) {
    const [item] = list.data.items;
    const [session] = item.sessions;
    const id = randomUUID();
    const teacher = randomUUID();
    await db.$executeRaw`INSERT INTO grupo2.exchanges
      (id,round_id,kind,state,response_deadline,version,created,updated)
      VALUES (${id},${round},'chain',${item.state},${deadline},${item.version}::int,${created},${created})`;
    await db.$executeRaw`INSERT INTO grupo2.exchange_members (exchange_id,participant_id,response)
      VALUES (${id},${teacher},'accepted'),(${id},${member},'accepted')`;
    await db.$executeRaw`INSERT INTO grupo2.sessions
      (id,exchange_id,teacher_id,learner_id,subject_id,topic_ids,start_at,end_at,modality,meeting_url,state)
      VALUES (${randomUUID()},${id},${teacher},${member},'subject-a04',ARRAY[]::text[],
        ${new Date(session.startAt)},${new Date(session.endAt)},'online',${session.meetingUrl},${session.state})`;
  }
}

try {
  configureHttp(app);
  await app.listen(0, '127.0.0.1');
  await jobs.transaction(seed);
  const origin = await app.getUrl();
  const grant = { ownerId, scope, expiresAt: Date.now() + 60_000, signal: new AbortController().signal };
  const filters = [];
  const reader = boomerangReader(grant, async (path, { signal }) => {
    signal.throwIfAborted();
    const url = new URL(path, origin);
    assert.equal(url.origin, origin);
    if (url.pathname === '/api/v1/boomerang/disponibilidad') {
      assert.deepEqual(Object.fromEntries(url.searchParams), { from: new Date(from).toISOString(), to: new Date(to).toISOString() });
      return Response.json(slots);
    }
    assert.equal(url.pathname, '/api/v1/boomerang/intercambios');
    filters.push(url.searchParams.get('state'));
    const result = await fetch(url, { signal, redirect: 'error', cache: 'no-store', headers: { authorization: bearer() } });
    assert.equal(result.status, 200);
    return result;
  });
  const personal = { start: '2026-12-14T16:00:00.000Z', end: '2026-12-14T16:30:00.000Z' };
  const plan = { windows: [{ start: from, end: to }], busy: [personal], minimumMinutes: 25 };
  const preview = stamp => previewTutoring(ownerId, plan, reader, now, undefined, stamp);
  const initial = await preview();
  const before = [personal, ...tutoring(sample).sessions.map(s => s.interval)];
  assert.deepEqual(filters, ['confirmed', 'scheduled']);
  assert.deepEqual(initial.busy, before);
  assert.ok(initial.stamp);
  assert.deepEqual(await preview(initial.stamp), initial);
  assert.ok(!JSON.stringify(initial).includes('example.invalid/private'));

  // Apply each persisted state change in one transaction, without claiming a cancellation endpoint.
  let previous = initial;
  for (const [index, state] of ['confirmed', 'scheduled'].entries()) {
    await jobs.transaction(async db => {
      const [changed] = await db.$queryRaw`UPDATE grupo2.exchanges SET state='cancelled',
        cancel_reason='cancelled_by_participant', version=version+1, updated=now()
        WHERE round_id=${round} AND state=${state} RETURNING id`;
      assert.ok(changed);
      assert.equal(await db.$executeRaw`UPDATE grupo2.sessions SET state='cancelled', meeting_url=NULL
        WHERE exchange_id=${changed.id}`, 1);
    });
    await assert.rejects(preview(previous.stamp), { status: 409, code: 'RECONFIRM_TUTORING' });
    previous = await preview();
    assert.deepEqual(previous.busy, [personal, ...before.slice(index + 2)]);
    assert.deepEqual(initial.busy, before);
  }
  console.log('A-04 HTTP · confirmed y scheduled, 409 tras cada cancelación SQL y compromiso personal conservado');
} finally {
  try {
    await jobs.transaction(async db => {
      await db.$executeRaw`DELETE FROM grupo2.rounds WHERE id=${round}`;
      await db.$executeRaw`DELETE FROM grupo2.profiles WHERE owner=${ownerId} AND participant_id=${member}`;
    });
  } finally {
    await app.close();
  }
}
