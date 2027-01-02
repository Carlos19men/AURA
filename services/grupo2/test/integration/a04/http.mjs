// The real ChronoStudy reader and planner against the real Boomerang API, over loopback and PostgreSQL.
// Simulated: identity, confirmations, the calendar, and the proposals that a round would publish.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../../dist/app.module.js';
import { CALENDAR_CONNECTIONS } from '../../../dist/boomerang/calendar.js';
import { ExchangeWorker } from '../../../dist/boomerang/scheduling/worker.js';
import { Jobs } from '../../../dist/operations/jobs.js';
import { LOCAL_TOKEN, loadConfig } from '../../../dist/shared/config.js';
import { CONFIRMATIONS } from '../../../dist/shared/confirmations.js';
import { fingerprint } from '../../../dist/shared/fingerprint.js';
import { configureHttp, HTTP_OPTIONS } from '../../../dist/shared/shared.module.js';

const database = process.env.G2_TEST_DATABASE_URL;
assert.ok(database && new URL(database).pathname.endsWith('_test') &&
  new URL(database).searchParams.get('schema') === 'grupo2', 'Use a disposable _test database with schema=grupo2');
assert.ok(process.argv[2], 'Pass the compiled G3 chronostudy/boomerang-reader.js path');
const requireReader = process.argv[3] === '--require-reader';
assert.equal(process.argv.length, requireReader ? 4 : 3, 'Expected a reader path and optionally --require-reader');
const moduleUrl = pathToFileURL(process.argv[2]);
const { boomerangReader, checkTutoringGrant } = await import(moduleUrl.href);
const { previewTutoring } = await import(new URL('./boomerang.js', moduleUrl).href);
const { StudyPlanner } = await import(new URL('./planner.js', moduleUrl).href);
const { Fault } = await import(new URL('../shared/http.js', moduleUrl).href);

const minute = 60_000;
const day = 1440 * minute;
// Three hours from 13:00 in Caracas, three days ahead. The simulated calendar is free all that time.
const noon = Math.floor(Date.now() / day) * day + 3 * day + 17 * 60 * minute;
const at = minutes => new Date(noon + minutes * minute);
const span = (from, to) => ({ start: at(from).toISOString(), end: at(to).toISOString() });
const lesson = span(30, 120);
// The tutoring starts when the class ends, so both make one interval.
const occupied = [span(30, 180)];
// ChronoStudy estimates 80 minutes for this exam.
const schedule = {
  source: 'manual', asOf: new Date().toISOString(), periodId: 'period-a04', minimumMinutes: 25,
  windows: [span(0, 180)], busy: [lesson],
  assessments: [{ evaluationId: 'exam-a04', topic: 'Graphs', dueAt: new Date(noon + day).toISOString(), weightPercent: 40, difficulty: 1, mastery: 3 }],
};
const untouched = structuredClone(schedule);
const planner = new StudyPlanner();
const run = 'a04-' + randomUUID();

// The scenarios decide when the calendar work happens.
ExchangeWorker.prototype.onApplicationBootstrap = () => {};
const app = await NestFactory.create(AppModule.register(loadConfig({ GRUPO2_MODE: 'local', DATABASE_URL: database })),
  { ...HTTP_OPTIONS, logger: false, abortOnError: false });
const jobs = app.get(Jobs);
const worker = app.get(ExchangeWorker);
let origin;
const usedConfirmations = [];

function bearer(sub, scope) {
  const iat = Math.floor(Date.now() / 1000);
  const claims = { iss: LOCAL_TOKEN.issuer, azp: LOCAL_TOKEN.issuer, sub, aud: 'g2.boomerang', role: 'USER', scope, iat, exp: iat + 90, jti: randomUUID() };
  const input = [{ alg: 'HS256', typ: 'JWT' }, claims].map(x => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');
  return 'Bearer ' + input + '.' + createHmac('sha256', LOCAL_TOKEN.secret).update(input).digest('base64url');
}

/** One student with exchanges in the given states. Every session is [from, to, state], in minutes. */
async function student(exchanges) {
  const id = randomUUID();
  const [owner, partner] = [`${run}-${id}`, `${run}-${id}-partner`];
  app.get(CALENDAR_CONNECTIONS).set(owner, 'connected');
  const ids = exchanges.map(() => randomUUID());
  await jobs.transaction(async db => {
    const now = new Date();
    for (const who of [owner, partner]) {
      await db.$executeRaw`INSERT INTO grupo2.profiles
        (owner,participant_id,version,state,role,modalities,campus_ids,session_minutes,max_exchanges_per_week,created,updated)
        VALUES (${who},${who + '-id'},1,'active','exchange',ARRAY['online'],ARRAY[]::text[],60,5,${now},${now})`;
    }
    for (const [i, { state, sessions }] of exchanges.entries()) {
      const answer = state === 'proposed' ? 'pending' : 'accepted';
      const work = state === 'confirmed' ? now : null;
      await db.$executeRaw`INSERT INTO grupo2.exchanges (id,round_id,kind,state,response_deadline,version,created,updated,confirmed_at,next_attempt_at,cancel_reason)
        VALUES (${ids[i]},${run},'chain',${state},${new Date(+now + day)},1,${now},${now},${work},${work},${state === 'cancelled' ? 'rejected' : null})`;
      await db.$executeRaw`INSERT INTO grupo2.exchange_members (exchange_id,participant_id,response)
        VALUES (${ids[i]},${owner + '-id'},${answer}),(${ids[i]},${partner + '-id'},${answer})`;
      for (const [turn, [from, to, status]] of sessions.entries()) {
        // In a pair each person teaches once.
        const [teacher, learner] = turn ? [owner, partner] : [partner, owner];
        await db.$executeRaw`INSERT INTO grupo2.sessions
          (id,exchange_id,teacher_id,learner_id,subject_id,topic_ids,start_at,end_at,modality,meeting_url,state)
          VALUES (${randomUUID()},${ids[i]},${teacher + '-id'},${learner + '-id'},'subject-private',ARRAY[]::text[],${at(from)},${at(to)},'online',
            ${status === 'scheduled' ? 'https://meet.example.invalid/private' : null},${status})`;
      }
    }
  });

  const consent = new AbortController();
  const grant = { ownerId: owner, scope: 'boomerang:read', expiresAt: Date.now() + minute, signal: consent.signal };
  const calls = [];
  const received = [];
  const hooks = { before: async () => {}, after: () => {}, complete: true, slots: true, version: value => value };
  const request = async (path, signal) => {
    const url = new URL(path, origin);
    assert.equal(url.origin, origin);
    const name = url.pathname.split('/').at(-1);
    calls.push(name + (url.searchParams.has('state') ? ':' + url.searchParams.get('state') : ''));
    await hooks.before(calls);
    return fetch(url, { signal, redirect: 'error', cache: 'no-store', headers: { authorization: bearer(owner, 'boomerang:read') } });
  };
  // The provider test checks the version after the read. In strict mode only the
  // consumer can reject mismatches, including a change on the final empty page.
  const versions = new Set();
  const read = boomerangReader(grant, async (path, { signal }) => {
    const reply = await request(path, signal);
    assert.equal(reply.status, 200);
    const body = await reply.json();
    const headers = new Headers();
    if (path.includes('/intercambios?')) {
      const version = hooks.version(reply.headers.get('X-Occupancy-Version'), path);
      if (version !== null) headers.set('X-Occupancy-Version', version);
      if (!requireReader) versions.add(version);
    }
    if (path.includes('/disponibilidad?') && hooks.complete) {
      // Boomerang marks its simulated calendar as partial. Google will provide complete coverage (D04).
      assert.equal(body.meta.completeness, 'partial');
      Object.assign(body.meta, { completeness: 'complete', missingFields: [] });
      if (!hooks.slots) body.data.windows = [];
    }
    return Response.json(body, { headers });
  });
  const observed = async (...args) => {
    const result = await read(...args);
    received.push(result);
    hooks.after();
    return result;
  };
  /**
   * Every page names all the occupations in its own snapshot, whatever its filter is. With the same name in all of them,
   * together they are what Boomerang held at the last one.
   */
  const preview = async stamp => {
    versions.clear();
    const view = await previewTutoring(owner, schedule, observed, Date.now(), consent.signal, stamp);
    checkTutoringGrant(grant, owner);
    if (!requireReader) {
      if (!versions.size || [...versions].some(value => !value || !/^[0-9a-f]{64}$/.test(value)))
        throw new Fault(503, 'MANUAL_ENTRY_AVAILABLE');
      if (versions.size > 1) throw new Fault(409, 'RECONFIRM_TUTORING');
    }
    return view;
  };
  const plan = async () => {
    const seen = await preview();
    return { ...seen, plan: planner.create({ ...schedule, busy: seen.busy }) };
  };
  async function write(who, exchangeId, action, body) {
    const operationId = action === 'respuesta' ? 'boomerang_responder_intercambio' : 'boomerang_cancelar_intercambio';
    const confirmation = randomUUID();
    usedConfirmations.push(fingerprint(confirmation));
    app.get(CONFIRMATIONS).grant(confirmation, { subject: who, operationId,
      inputFingerprint: fingerprint({ path: { exchangeId }, query: {}, body }), expiresAt: new Date(Date.now() + minute) });
    const reply = await fetch(`${origin}/api/v1/boomerang/intercambios/${exchangeId}/${action}`, {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', authorization: bearer(who, 'boomerang:write'), 'idempotency-key': randomUUID(), 'x-confirmation-id': confirmation },
    });
    const result = await reply.json();
    assert.equal(reply.status, 200, JSON.stringify(result));
    return result.data;
  }
  return {
    ids, calls, received, hooks, consent, preview, plan,
    grant,
    answer: (who, exchangeId, version) => write(who === 'owner' ? owner : partner, exchangeId, 'respuesta', { expectedVersion: version, decision: 'accept' }),
    accept: async (exchangeId, version) => {
      await write(owner, exchangeId, 'respuesta', { expectedVersion: version, decision: 'accept' });
      return write(partner, exchangeId, 'respuesta', { expectedVersion: version + 1, decision: 'accept' });
    },
    cancel: (exchangeId, version) => write(partner, exchangeId, 'cancelacion', { expectedVersion: version, reason: null }),
  };
}

const minutes = plan => plan.sessions.reduce((sum, { interval }) => sum + (Date.parse(interval.end) - Date.parse(interval.start)) / minute, 0);
const reconfirm = { status: 409, code: 'RECONFIRM_TUTORING' };
const manual = { status: 503, code: 'MANUAL_ENTRY_AVAILABLE' };
const drain = async () => { while (await worker.tick()); };

async function lifecycle() {
  const s = await student([{ state: 'proposed', sessions: [[120, 180, 'proposed']] }]);
  const [id] = s.ids;
  const proposed = await s.plan();
  assert.deepEqual(proposed.busy, [lesson]);
  assert.equal(minutes(proposed.plan), 80);

  const { state, version } = await s.accept(id, 1);
  assert.equal(state, 'confirmed');
  await assert.rejects(s.preview(proposed.stamp), reconfirm);
  const confirmed = await s.plan();
  const saved = structuredClone(confirmed.plan);
  assert.deepEqual(confirmed.busy, occupied);
  assert.equal(minutes(confirmed.plan), 30);
  assert.equal(confirmed.plan.effort[0].unscheduledMinutes, 50);
  assert.deepEqual(await s.preview(confirmed.stamp), { busy: confirmed.busy, study: confirmed.study, suggestions: confirmed.suggestions, stamp: confirmed.stamp });

  await drain();
  const scheduled = await s.plan();
  assert.deepEqual(scheduled.busy, confirmed.busy);
  assert.equal(minutes(scheduled.plan), 30);

  await s.cancel(id, version + 1);
  await assert.rejects(s.preview(scheduled.stamp), reconfirm);
  const cancelled = await s.plan();
  assert.deepEqual(cancelled.busy, [lesson]);
  assert.equal(minutes(cancelled.plan), 80);
  assert.deepEqual(confirmed.plan, saved);
  // Only intervals, states and the fingerprint leave the reader.
  for (const result of s.received) {
    assert.deepEqual(Object.keys(result).sort(), ['sessions', 'stamp', 'windows']);
    for (const session of result.sessions) assert.deepEqual(Object.keys(session).sort(), ['interval', 'state']);
    for (const text of ['private', 'invalid', run, id]) assert.ok(!JSON.stringify(result).includes(text));
  }
  return 'propuesta 80 min · confirmada 30 · agendada 30 · cancelada 80';
}

async function onlyCurrentSessions() {
  const s = await student([
    { state: 'scheduled', sessions: [[-30, 30, 'completed'], [120, 180, 'scheduled']] },
    { state: 'cancelled', sessions: [[-30, 30, 'cancelled']] },
    // The same time as the class. It must not be subtracted again.
    { state: 'scheduled', sessions: [[60, 120, 'scheduled']] },
  ]);
  const { busy, study } = await s.preview();
  assert.deepEqual(study, [span(0, 30)]);
  assert.deepEqual(busy, occupied);
  s.hooks.slots = false;
  const without = await s.preview();
  assert.deepEqual(without.study, study);
  assert.deepEqual(without.suggestions, []);
  // Planning by hand does not read Boomerang and can cover 31 days.
  const before = s.calls.length;
  const long = planner.create({ ...schedule, windows: [span(0, 180), span(30 * 1440, 30 * 1440 + 180)] });
  assert.equal(minutes(long), 80);
  assert.equal(s.calls.length, before);
  s.hooks.complete = false;
  await assert.rejects(s.preview(), manual);
  return 'sesiones terminadas o canceladas fuera, solape contado una vez, plan manual disponible';
}

/** Two pages of confirmed exchanges. The first one is the only one inside the study window. */
async function busyStudent(page) {
  const rest = Array.from({ length: 51 }, (_, i) => ({ state: 'confirmed', sessions: [[1440 + 90 * i, 1500 + 90 * i, 'proposed']] }));
  const s = await student([{ state: 'confirmed', sessions: [[120, 180, 'proposed']] }, ...rest]);
  await jobs.transaction(async db => {
    // The list starts with the latest change. Only the tutoring under test has calendar work left.
    await db.$executeRaw`UPDATE grupo2.exchanges SET next_attempt_at=NULL WHERE round_id=${run} AND id<>${s.ids[0]}`;
    await db.$executeRaw`UPDATE grupo2.exchanges SET updated=${new Date(Date.now() + (page === 1 ? minute : -minute))} WHERE id=${s.ids[0]}`;
  });
  return s;
}

async function changesWhilePaging() {
  // Requests: availability, two pages of confirmed exchanges, then the scheduled ones.
  // The tutoring moves from confirmed to scheduled just before one of them.
  // Readers without version checks can reject the duplicate first. Strict mode
  // requires the version conflict itself, before processing another page.
  const duplicate = requireReader ? reconfirm : error =>
    [manual, reconfirm].some(fault => fault.status === error.status && fault.code === error.code);
  for (const [page, request, refused] of [[1, 2, null], [1, 3, duplicate], [2, 3, reconfirm], [2, 4, duplicate]]) {
    const s = await busyStudent(page);
    s.hooks.before = async calls => { if (calls.length === request) await drain(); };
    // The reader refuses what it saw in both lists. The version refuses any other change between two pages.
    if (refused) await assert.rejects(s.preview(), refused);
    else assert.deepEqual((await s.preview()).busy, occupied);
    // The check does not need more requests.
    const expected = ['disponibilidad', 'intercambios:confirmed', 'intercambios:confirmed', 'intercambios:scheduled'];
    const stopped = refused && (requireReader || s.calls.length === request);
    assert.deepEqual(s.calls, stopped ? expected.slice(0, request) : expected);
    s.hooks.before = async () => {};
    assert.deepEqual((await s.preview()).busy, occupied);
  }

  // Cancelled during the first view, and again while an approved one is read a second time.
  // Every list still shows it as confirmed, so both fingerprints are stale.
  let took = 0;
  for (const approved of [false, true]) {
    const s = await busyStudent(1);
    const { stamp } = approved ? await s.preview() : {};
    s.calls.length = 0;
    s.hooks.before = async calls => { if (calls.length === 4) await s.cancel(s.ids[0], 1); };
    await assert.rejects(s.preview(stamp), reconfirm);
    s.hooks.before = async () => {};
    const started = performance.now();
    const fresh = await s.plan();
    took = Math.max(took, performance.now() - started);
    // Only the tutoring is released. The class stays.
    assert.deepEqual(fresh.busy, [lesson]);
    assert.equal(minutes(fresh.plan), 80);
  }
  assert.ok(took < 5000);

  // The same cancellation just before each request of a second reading, with one page of exchanges and with two.
  let moments = 0;
  for (const open of [() => student([{ state: 'confirmed', sessions: [[120, 180, 'proposed']] }]), () => busyStudent(1), () => busyStudent(2)]) {
    for (let request = 1, last = 1; request <= last; request++) {
      const s = await open();
      const { stamp } = await s.preview();
      last = s.calls.length;
      s.calls.length = 0;
      s.hooks.before = async calls => { if (calls.length === request) await s.cancel(s.ids[0], 1); };
      await assert.rejects(s.preview(stamp), reconfirm, `Cancelled before request ${request} of ${last}`);
      s.hooks.before = async () => {};
      const fresh = await s.plan();
      assert.deepEqual(fresh.busy, [lesson]);
      assert.equal(minutes(fresh.plan), 80);
      moments++;
    }
  }

  // A proposal is confirmed just before one request and scheduled just before the same or a later one.
  // Each list by state can miss it, with or without another tutoring that stays where it was.
  const proposal = { state: 'proposed', sessions: [[120, 180, 'proposed']] };
  for (const others of [[], [{ state: 'scheduled', sessions: [[30, 90, 'scheduled']] }]]) {
    for (let first = 1, last = 1; first <= last; first++) {
      for (let second = first; second <= last; second++) {
        const s = await student([proposal, ...others]);
        const { stamp } = await s.preview();
        last = s.calls.length;
        s.calls.length = 0;
        s.hooks.before = async calls => {
          if (calls.length === first) await s.accept(s.ids[0], 1);
          if (calls.length === second) await drain();
        };
        // The reader refuses a tutoring that it saw in both of its lists.
        const expected = first < 3 && second === 3 ? duplicate : reconfirm;
        await assert.rejects(s.preview(stamp), expected, `Confirmed before request ${first} and scheduled before ${second} of ${last}`);
        s.hooks.before = async () => {};
        const fresh = await s.plan();
        assert.deepEqual(fresh.busy, occupied);
        assert.equal(minutes(fresh.plan), 30);
        moments++;
      }
    }
  }

  // The opposite change, just before each request: the last acceptance arrives.
  for (let request = 1, last = 1; request <= last; request++) {
    const s = await student([{ state: 'proposed', sessions: [[120, 180, 'proposed']] }]);
    const { stamp } = await s.preview();
    last = s.calls.length;
    s.calls.length = 0;
    s.hooks.before = async calls => { if (calls.length === request) await s.accept(s.ids[0], 1); };
    await assert.rejects(s.preview(stamp), reconfirm, `Confirmed before request ${request} of ${last}`);
    s.hooks.before = async () => {};
    assert.deepEqual((await s.preview()).busy, occupied);
    moments++;
  }
  return `cambio de estado entre páginas, cancelación, confirmación o agenda en ${moments} momentos de la lectura · 51 intercambios leídos en ${Math.round(took)} ms`;
}

/** An acceptance that took its time before others and is saved after them, just before each request of the second reading. */
async function savedLate() {
  const others = Array.from({ length: 50 }, (_, i) => ({ state: 'cancelled', sessions: [[1440 + 90 * i, 1500 + 90 * i, 'cancelled']] }));
  let moments = 0;
  for (let request = 1, last = 1; request <= last; request++) {
    const s = await student([{ state: 'proposed', sessions: [[120, 180, 'proposed']] }, ...others]);
    const [id] = s.ids;
    const { stamp } = await s.preview();
    last = s.calls.length;
    s.calls.length = 0;
    await s.answer('owner', id, 1);
    let release;
    let locked;
    const held = new Promise(resolve => { release = resolve; });
    const ready = new Promise(resolve => { locked = resolve; });
    const blocking = jobs.transaction(async db => {
      await db.$queryRaw`SELECT id FROM grupo2.exchanges WHERE id=${id} FOR UPDATE`;
      locked();
      await held;
    });
    await Promise.race([ready, blocking]);
    const accepting = s.answer('partner', id, 2);
    try {
      const deadline = Date.now() + 3000;
      for (;;) {
        const [row] = await jobs.transaction(db => db.$queryRaw`SELECT count(*)::int AS waiting FROM pg_stat_activity
          WHERE datname=current_database() AND wait_event_type='Lock'`);
        if (row.waiting) break;
        assert.ok(Date.now() < deadline, 'Final acceptance never reached its lock');
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.exchanges SET updated=clock_timestamp()
        WHERE round_id=${run} AND state='cancelled'`);
      let saved = false;
      s.hooks.before = async calls => {
        if (calls.length !== request) return;
        release();
        await blocking;
        assert.equal((await accepting).state, 'confirmed');
        saved = true;
      };
      await assert.rejects(s.preview(stamp), reconfirm, `Saved before request ${request} of ${last}`);
      assert.ok(saved, 'The last acceptance must commit during this reading');
    } finally {
      release();
      await Promise.all([blocking, accepting]);
      s.hooks.before = async () => {};
    }
    const fresh = await s.plan();
    assert.deepEqual(fresh.busy, occupied);
    assert.equal(minutes(fresh.plan), 30);
    moments++;
  }
  return `confirmación guardada después de otras más recientes, en ${moments} momentos`;
}

async function expired() {
  const denied = { status: 403, code: 'TUTORING_ACCESS_DENIED' };
  for (let request = 1, last = 1; request <= last; request++) {
    const s = await busyStudent(1);
    const { stamp } = await s.preview();
    last = s.calls.length;
    s.calls.length = 0;
    // The signal stays open. Only the time of the permission is over.
    s.hooks.before = async calls => { if (calls.length === request) s.grant.expiresAt = Date.now() - 1; };
    await assert.rejects(s.preview(stamp), denied, `Expired during request ${request} of ${last}`);
    assert.equal(s.calls.length, request);
  }
  const s = await busyStudent(1);
  s.hooks.after = () => { s.grant.expiresAt = Date.now() - 1; };
  await assert.rejects(s.preview(), denied, 'Expired before the delivery');
  return 'permiso vencido en cada consulta y antes de entregar, sin más páginas';
}

async function uncheckedVersion() {
  const s = await student([{ state: 'confirmed', sessions: [[120, 180, 'proposed']] }]);
  const { stamp } = await s.preview();
  // A page with no scheduled items still carries the version of all occupations.
  for (const broken of [null, '', 'not-a-version', 'a'.repeat(64) + ', ' + 'b'.repeat(64)]) {
    s.hooks.version = (version, path) => path.includes('state=scheduled') ? broken : version;
    await assert.rejects(s.preview(stamp), manual);
  }
  s.hooks.version = value => value;
  assert.equal((await s.preview(stamp)).stamp, stamp);
  s.hooks.before = async calls => { if (calls.at(-1) === 'intercambios:scheduled') throw new Error('Boomerang is down'); };
  await assert.rejects(s.preview(stamp), manual);
  return 'sin comprobación final no se entrega la vista';
}

async function revoked() {
  const s = await student([{ state: 'confirmed', sessions: [[120, 180, 'proposed']] }]);
  s.hooks.before = async calls => { if (calls.length === 2) s.consent.abort(); };
  await assert.rejects(s.preview(), { status: 403, code: 'TUTORING_ACCESS_DENIED' });
  await assert.rejects(s.preview(), { status: 403, code: 'TUTORING_ACCESS_DENIED' });
  assert.equal(s.calls.length, 2);
  return 'permiso retirado, sin más consultas';
}

try {
  console.log(requireReader ? 'A-04 · comprobación de cabeceras a cargo de ChronoStudy'
    : 'A-04 · comprobación de cabeceras en el ensayo de G2. Para exigirla al lector usa --require-reader');
  configureHttp(app);
  await app.listen(0, '127.0.0.1');
  origin = await app.getUrl();
  await jobs.transaction(async db => {
    const pending = await db.$queryRaw`SELECT 1::int AS n FROM grupo2.exchanges WHERE next_attempt_at IS NOT NULL OR state='proposed' LIMIT 1`;
    assert.equal(pending.length, 0, 'Use an isolated database without pending exchanges or competing workers');
    const now = new Date();
    await db.$executeRaw`INSERT INTO grupo2.rounds
      (id,state,version,scheduled_at,started_at,completed_at,horizon_from,horizon_to,response_deadline)
      VALUES (${run},'completed',1,${now},${now},${now},${now},${new Date(+now + 14 * day)},${new Date(+now + day)})`;
  });
  for (const scenario of [lifecycle, onlyCurrentSessions, changesWhilePaging, savedLate, expired, uncheckedVersion, revoked]) {
    console.log('INT-02 · ' + await scenario());
  }
  assert.deepEqual(schedule, untouched);
} finally {
  try {
    await jobs.transaction(async db => {
      await db.$executeRaw`DELETE FROM grupo2.outbox WHERE starts_with(recipient,${run})`;
      await db.$executeRaw`DELETE FROM grupo2.rounds WHERE id=${run}`;
      await db.$executeRaw`DELETE FROM grupo2.receipts WHERE starts_with(subject,${run})`;
      await db.$executeRaw`DELETE FROM grupo2.profiles WHERE starts_with(owner,${run})`;
      await db.$executeRaw`DELETE FROM grupo2.confirmations WHERE digest IN (SELECT jsonb_array_elements_text(${JSON.stringify(usedConfirmations)}::jsonb))`;
    });
  } finally {
    await app.close();
  }
}
