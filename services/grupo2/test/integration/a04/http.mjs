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
const moduleUrl = pathToFileURL(process.argv[2]);
const { boomerangReader } = await import(moduleUrl.href);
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
const occupies = exchange => exchange.sessions.some(x => ['proposed', 'scheduled'].includes(x.state) &&
  Date.parse(x.startAt) < +at(180) && Date.parse(x.endAt) > +at(0));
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
  const hooks = { before: async () => {}, complete: true, slots: true };
  const request = async (path, signal) => {
    const url = new URL(path, origin);
    assert.equal(url.origin, origin);
    const name = url.pathname.split('/').at(-1);
    calls.push(name + (url.searchParams.has('state') ? ':' + url.searchParams.get('state') : ''));
    await hooks.before(calls);
    return fetch(url, { signal, redirect: 'error', cache: 'no-store', headers: { authorization: bearer(owner, 'boomerang:read') } });
  };
  // Each exchange that takes time from this schedule, as the reader saw them.
  const seen = new Map();
  const revision = ({ state, version, sessions }) => JSON.stringify([state, version, sessions.map(x => [x.sessionId, x.state])]);
  // A proposal does not take time yet.
  const takesTime = x => ['confirmed', 'scheduled'].includes(x.state) && occupies(x);
  const read = boomerangReader(grant, async (path, { signal }) => {
    const reply = await request(path, signal);
    assert.equal(reply.status, 200);
    const body = await reply.json();
    if (path.includes('/intercambios?')) for (const x of body.data.items.filter(takesTime)) seen.set(x.exchangeId, x);
    if (path.includes('/disponibilidad?') && hooks.complete) {
      // Boomerang marks its simulated calendar as partial. Google will provide complete coverage (D04).
      assert.equal(body.meta.completeness, 'partial');
      Object.assign(body.meta, { completeness: 'complete', missingFields: [] });
      if (!hooks.slots) body.data.windows = [];
    }
    return Response.json(body);
  });
  const observed = async (...args) => {
    const result = await read(...args);
    received.push(result);
    return result;
  };
  /** One page with every exchange of the student. Without the filter by state, none can hide between two lists. */
  async function page(signal, cursor = null) {
    const reply = await request('/api/v1/boomerang/intercambios?limit=50' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''), signal);
    if (reply.status !== 200) throw new Error('Boomerang answered ' + reply.status);
    return (await reply.json()).data;
  }
  async function everything(signal) {
    const all = new Map();
    let cursor = null;
    do {
      const { items, page: { nextCursor } } = await page(signal, cursor);
      for (const x of items) all.set(x.exchangeId, x);
      cursor = nextCursor;
    } while (cursor);
    return all;
  }
  const revisions = exchanges => [...exchanges].map(([id, x]) => `${id} ${revision(x)}`).sort().join();
  /**
   * Versions only grow, and a change moves an exchange to the top of the list. Two equal readings in a row are what
   * Boomerang held between them, and the first page tells whether something changed since. If it did, read again.
   * The signal limits the whole check.
   */
  async function unchanged(signal) {
    let current = await everything(signal);
    for (let settled = false; !settled;) {
      const before = revisions(current);
      current = await everything(signal);
      settled = before === revisions(current) &&
        (await page(signal)).items.every(x => current.has(x.exchangeId) && revision(x) === revision(current.get(x.exchangeId)));
    }
    return revisions([...current].filter(([, x]) => takesTime(x))) === revisions(seen);
  }
  const preview = async stamp => {
    seen.clear();
    // One limit for the whole reading, including the final check.
    const signal = AbortSignal.any([consent.signal, AbortSignal.timeout(5000)]);
    const view = await previewTutoring(owner, schedule, observed, Date.now(), consent.signal, stamp);
    const current = await unchanged(signal).catch(() => {
      throw consent.signal.aborted ? new Fault(403, 'TUTORING_ACCESS_DENIED') : new Fault(503, 'MANUAL_ENTRY_AVAILABLE');
    });
    if (!current) throw new Fault(409, 'RECONFIRM_TUTORING');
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
  for (const [page, request, consistent] of [[1, 2, true], [1, 3, false], [2, 3, true], [2, 4, false]]) {
    const s = await busyStudent(page);
    s.hooks.before = async calls => { if (calls.length === request) await drain(); };
    // Seen in both lists, the reading is refused. It never loses the tutoring.
    if (consistent) assert.deepEqual((await s.preview()).busy, occupied);
    else await assert.rejects(s.preview(), manual);
    assert.deepEqual(s.calls, ['disponibilidad', 'intercambios:confirmed', 'intercambios:confirmed', 'intercambios:scheduled',
      // Two readings of two pages, and the first page again.
      ...(consistent ? Array(5).fill('intercambios') : [])]);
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
        const expected = first < 3 && second === 3 ? manual : reconfirm;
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

async function uncheckedVersion() {
  const s = await student([{ state: 'confirmed', sessions: [[120, 180, 'proposed']] }]);
  const { stamp } = await s.preview();
  s.hooks.before = async calls => { if (calls.at(-1) === 'intercambios') throw new Error('Boomerang is down'); };
  await assert.rejects(s.preview(stamp), manual);
  s.hooks.before = async () => {};
  assert.equal((await s.preview(stamp)).stamp, stamp);
  s.hooks.before = async calls => { if (calls.at(-1) === 'intercambios') s.consent.abort(); };
  await assert.rejects(s.preview(stamp), { status: 403, code: 'TUTORING_ACCESS_DENIED' });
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
  for (const scenario of [lifecycle, onlyCurrentSessions, changesWhilePaging, uncheckedVersion, revoked]) {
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
