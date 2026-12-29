import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ACADEMIC_CATALOG, type LocalAcademicCatalog } from '../../src/boomerang/academic-catalog.js';
import { CALENDAR_CONNECTIONS, type LocalCalendarConnections } from '../../src/boomerang/calendar.js';
import { Jobs } from '../../src/operations/jobs.js';
import { CONFIRMATIONS, type LocalConfirmations } from '../../src/shared/confirmations.js';
import { fingerprint } from '../../src/shared/fingerprint.js';
import type { OperationId } from '../../src/shared/operations.js';
import { contractError, NOW, startApp, tokenFor } from '../http/harness.js';

const READ = 'boomerang_consultar_perfil';
const SAVE = 'boomerang_actualizar_perfil';
const TOPICS = 'boomerang_consultar_catalogo_temas';
const KEEP = 'boomerang_mantener_tema';
const PROFILE = '/api/v1/boomerang/perfil';
const CATALOG = '/api/v1/boomerang/temas';
const MATH = 'subject-example-01';
const PHYSICS = 'subject-example-02';

const url = process.env.G2_TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('G2_TEST_DATABASE_URL must name a disposable database ending in _test');

const { app, clock, send, close } = await startApp({ env: { GRUPO2_MODE: 'local', DATABASE_URL: url }, doubles: false, limited: false });
const jobs = app.get(Jobs);
const calendar = app.get<LocalCalendarConnections>(CALENDAR_CONNECTIONS);
const subjects = app.get<LocalAcademicCatalog>(ACADEMIC_CATALOG);
const run = `bm01-${randomUUID()}`;
const admin = `${run}-admin`;
let student = '';
let topic = '';

interface Topic { topicId: string; name: string; version: number; state: string }
interface Page { items: Topic[]; page: { nextCursor: string | null } }
interface Profile { participantId: string; version: number; eligibility: { eligible: boolean; reasons: string[] }; queuePriority: boolean }

const bearer = (id: OperationId, sub: string, role = 'USER') => ({ authorization: `Bearer ${tokenFor(id, { sub, role })}` });
const checked = async (id: OperationId, reply: ReturnType<typeof send>) => {
  const result = await reply;
  expect(contractError(id, result.status, result.body), `${id} ${result.status}`).toBeNull();
  return result;
};
/** The headers a platform would send after the person confirms exactly this input. */
const confirmed = (id: OperationId, sub: string, path: Record<string, string>, body: unknown) => {
  const confirmationId = randomUUID();
  app.get<LocalConfirmations>(CONFIRMATIONS).grant(confirmationId, {
    subject: sub, operationId: id, inputFingerprint: fingerprint({ path, query: {}, body }), expiresAt: new Date(clock.now.getTime() + 60_000),
  });
  return { ...bearer(id, sub, id === KEEP ? 'ADMIN' : 'USER'), 'idempotency-key': randomUUID(), 'x-confirmation-id': confirmationId };
};
const save = (body: unknown, headers = confirmed(SAVE, student, {}, body)) => checked(SAVE, send('PUT', PROFILE, headers, body));
const read = (sub = student) => checked(READ, send('GET', PROFILE, bearer(READ, sub)));
const keep = (topicId: string, change: object = {}) => {
  const body = { expectedVersion: 0, subjectId: MATH, name: 'Derivadas', state: 'active', ...change };
  return checked(KEEP, send('PUT', `${CATALOG}/${encodeURIComponent(topicId)}`, confirmed(KEEP, admin, { topicId }, body), body));
};
const topics = (query: string) => checked(TOPICS, send('GET', `${CATALOG}?${query}`, bearer(TOPICS, student)));

const offer = (change: object = {}) => ({ subjectId: MATH, topicIds: [] as string[], evidence: { kind: 'declared_grade', declaredGrade: 18.5, note: null, verified: false }, ...change });
const need = (change: object = {}) => ({ subjectId: PHYSICS, topicIds: [] as string[], neededBy: '2027-01-18' as string | null, ...change });
const preferences = { modalities: ['in_person', 'online'], campusIds: ['campus-example-01'], sessionMinutes: 60, maxExchangesPerWeek: 2 };
const draft = (change: object = {}) => ({ expectedVersion: 0, state: 'active', role: 'exchange', preferences, offers: [offer()], needs: [need()], ...change });
const pathsOf = (reply: Awaited<ReturnType<typeof save>>) => (reply.body.errors ?? []).map((error) => error.path);

beforeEach(() => {
  clock.now = NOW;
  student = `${run}-${randomUUID()}`;
  topic = `${run}-${randomUUID()}`;
  calendar.set(student, 'connected');
});

afterAll(async () => {
  try {
    await jobs.transaction(async (db) => {
      await db.$executeRaw`DELETE FROM grupo2.profiles WHERE starts_with(owner, ${run})`;
      await db.$executeRaw`DELETE FROM grupo2.topics WHERE starts_with(id, ${run})`;
      await db.$executeRaw`DELETE FROM grupo2.receipts WHERE starts_with(subject, ${run})`;
    });
  } finally {
    await close();
  }
});

describe('BM-01 · profile', () => {
  it('creates, reads and replaces the whole profile of its owner', async () => {
    expect((await read()).status).toBe(404);
    await keep(topic);
    const created = await save(draft({ offers: [offer({ topicIds: [topic] }), offer({ subjectId: PHYSICS, evidence: { kind: 'none', declaredGrade: null, note: 'Preparé a dos compañeros', verified: false } })] }));
    expect(created.status).toBe(200);
    expect(created.body.data).toMatchObject({ version: 1, state: 'active', role: 'exchange', preferences, needs: [need()], calendar: { state: 'connected', scope: 'freebusy_readonly' },
      offers: [{ topicIds: [topic], evidence: { declaredGrade: 18.5 } }, { subjectId: PHYSICS }], eligibility: { eligible: true, reasons: [] }, queuePriority: false, updatedAt: NOW.toISOString() });
    const { participantId } = created.body.data as Profile;
    expect(participantId).not.toContain(student);
    expect((await read()).body.data).toEqual(created.body.data);
    expect((await read(`${student}-other`)).status).toBe(404);

    clock.now = new Date(NOW.getTime() + 60_000);
    const online = { modalities: ['online'], campusIds: [], sessionMinutes: 45, maxExchangesPerWeek: 5 };
    const replaced = await save(draft({ expectedVersion: 1, preferences: online, offers: [offer()], needs: [need({ neededBy: null })] }));
    expect(replaced.body.data).toMatchObject({ participantId, version: 2, preferences: online, offers: [offer()], needs: [need({ neededBy: null })], updatedAt: clock.now.toISOString() });
    expect((await read()).body.data).toEqual(replaced.body.data);
  });

  it('rejects an old version, applies one of two concurrent changes and repeats a result once', async () => {
    expect((await save(draft({ expectedVersion: 1 }))).status).toBe(409);
    const creations = await Promise.all([save(draft()), save(draft({ state: 'paused' }))]);
    expect(creations.map((reply) => reply.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect((await save(draft())).status).toBe(409);

    const body = draft({ expectedVersion: 1, needs: [] });
    const headers = confirmed(SAVE, student, {}, body);
    const [first, repeated] = await Promise.all([save(body, headers), save(body, headers)]);
    expect([first.status, repeated.status]).toEqual([200, 200]);
    expect(repeated.body.data).toEqual(first.body.data);
    const changes = await Promise.all([save(draft({ expectedVersion: 2 })), save(draft({ expectedVersion: 2, needs: [] }))]);
    expect(changes.map((reply) => reply.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect((await read()).body.data).toMatchObject({ version: 3 });
  });

  it('needs the confirmation of the student', async () => {
    const body = draft();
    expect((await save(body, { ...confirmed(SAVE, student, {}, body), 'x-confirmation-id': randomUUID() })).status).toBe(403);
    expect((await read()).status).toBe(404);
  });

  it('accepts the limits of the contract and rejects one more', async () => {
    const ids = Array.from({ length: 11 }, (_, i) => `${topic}-${i}`);
    for (const id of ids) await keep(id);
    const full = (offers: number, needs: number, perEntry: number) =>
      draft({ offers: Array.from({ length: offers }, () => offer({ topicIds: ids.slice(0, perEntry) })), needs: Array.from({ length: needs }, () => need()) });
    for (const body of [full(21, 20, 1), full(20, 21, 1), full(1, 1, 11)]) expect((await save(body)).status).toBe(422);
    expect((await save(full(20, 20, 10))).status).toBe(200);
  });

  it('points at each invalid field', async () => {
    await keep(topic);
    await keep(`${topic}-retired`, { state: 'retired' });
    expect((await save(draft({ preferences: { ...preferences, campusIds: [] } }))).status).toBe(422);
    expect(pathsOf(await save(draft({ role: 'volunteer_tutor' })))).toEqual(['/needs']);
    expect(pathsOf(await save(draft({ preferences: { ...preferences, modalities: ['online'] } })))).toEqual(['/preferences/campusIds']);
    expect(pathsOf(await save(draft({
      preferences: { ...preferences, campusIds: ['campus-example-01', 'campus-unknown'] },
      offers: [offer({ subjectId: 'subject-unknown' }), offer({ subjectId: PHYSICS, topicIds: [topic] }), offer({ topicIds: [topic, `${topic}-retired`, `${topic}-missing`] })],
      needs: [need({ neededBy: '0000-01-01' })],
    })))).toEqual(['/preferences/campusIds/1', '/offers/0/subjectId', '/needs/0/neededBy', '/offers/1/topicIds/0', '/offers/2/topicIds/1', '/offers/2/topicIds/2']);
    expect((await read()).status).toBe(404);
  });
});

describe('BM-01 · eligibility', () => {
  it('keeps retired topics in place but rejects moving or duplicating them', async () => {
    await keep(topic);
    const old = offer({ topicIds: [topic] });
    expect((await save(draft({ offers: [old] }))).status).toBe(200);
    await keep(topic, { expectedVersion: 1, state: 'retired' });
    const moved = draft({ expectedVersion: 1, offers: [], needs: [need({ subjectId: MATH, topicIds: [topic] })] });
    expect(pathsOf(await save(moved))).toEqual(['/needs/0/topicIds/0']);
    expect(pathsOf(await save(draft({ expectedVersion: 1, offers: [old, old] })))).toEqual(['/offers/1/topicIds/0']);
    expect((await save(draft({ expectedVersion: 1, offers: [old], state: 'paused' }))).status).toBe(200);
  });

  it('saves a profile without calendar and lets a volunteer take part without needs', async () => {
    calendar.set(student, 'not_connected');
    const volunteer = draft({ role: 'volunteer_tutor', needs: [] });
    expect((await save(volunteer)).body.data).toMatchObject({ calendar: { state: 'not_connected', scope: null }, eligibility: { eligible: false, reasons: ['calendar_not_connected'] } });
    calendar.set(student, 'connected');
    expect((await read()).body.data).toMatchObject({ version: 1, eligibility: { eligible: true, reasons: [] } });
  });

  it('stops counting an offer when its topics or its subject are withdrawn, without deleting it', async () => {
    await keep(topic);
    await keep(`${topic}-b`);
    const body = draft({ offers: [offer({ topicIds: [topic, `${topic}-b`] })] });
    expect((await save(body)).body.data).toMatchObject({ eligibility: { eligible: true } });
    await keep(topic, { expectedVersion: 1, state: 'retired' });
    expect((await read()).body.data).toMatchObject({ eligibility: { eligible: true } });
    await keep(`${topic}-b`, { expectedVersion: 1, state: 'retired' });
    expect((await read()).body.data).toMatchObject({ version: 1, offers: body.offers, eligibility: { eligible: false, reasons: ['no_offers'] } });
    // The student can still edit the rest of the profile, but nobody can add a retired topic.
    expect((await save({ ...body, expectedVersion: 1, state: 'paused' })).body.data).toMatchObject({ eligibility: { reasons: ['no_offers', 'paused'] } });

    expect((await save(draft({ expectedVersion: 2 }))).body.data).toMatchObject({ eligibility: { eligible: true } });
    subjects.withdraw(PHYSICS);
    try {
      expect((await read()).body.data).toMatchObject({ needs: [need()], eligibility: { reasons: ['no_needs'] } });
    } finally {
      subjects.restore(PHYSICS);
    }
  });
});

describe('BM-02 · availability of the verified owner', () => {
  const id = 'boomerang_consultar_disponibilidad';
  const url = '/api/v1/boomerang/disponibilidad?from=2026-12-28T12:00:00Z&to=2026-12-28T15:00:00Z';
  const get = (sub = student, query = '') => checked(id, send('GET', url + query, bearer(id, sub)));

  it('reads the saved duration without exposing profile or calendar details', async () => {
    expect((await get()).status).toBe(404);
    expect((await save(draft())).status).toBe(200);
    const result = await get();
    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toContain('no-store');
    expect(result.body.meta?.completeness).toBe('partial');
    expect(result.body.data).toMatchObject({ minMinutes: 60, windows: [
      { startAt: '2026-12-28T08:00:00-04:00', endAt: '2026-12-28T09:00:00-04:00' },
    ] });
    expect((await get(student + '-other')).status).toBe(404);
    expect((await get(student, '&participantId=other')).status).toBe(422);
    const change = draft({ expectedVersion: 1, preferences: { ...preferences, sessionMinutes: 45 }, state: 'paused' });
    expect((await save(change)).status).toBe(200);
    expect((await get()).body.data).toMatchObject({ minMinutes: 45, windows: [
      { startAt: '2026-12-28T08:00:00-04:00' }, { startAt: '2026-12-28T10:15:00-04:00' },
    ] });
  });

  it('distinguishes a closed campus, revocation and calendar outage', async () => {
    const campus = { ...preferences, modalities: ['in_person'], campusIds: ['campus-example-02'] };
    expect((await save(draft({ preferences: campus }))).status).toBe(200);
    expect((await get()).body.data).toMatchObject({ windows: [] });
    calendar.set(student, 'revoked');
    expect((await get()).body.code).toBe('EXTERNAL_AUTHORIZATION_REQUIRED');
    calendar.set(student, 'error');
    expect((await get()).body.code).toBe('DEPENDENCY_UNAVAILABLE');
  });
});

describe('BM-01 · topics', () => {
  it('lets only an administrator keep the catalog, one version at a time', async () => {
    const body = { expectedVersion: 0, subjectId: MATH, name: 'Límites', state: 'active' };
    const headers = { ...confirmed(KEEP, student, { topicId: topic }, body), ...bearer(KEEP, student, 'USER') };
    expect((await send('PUT', `${CATALOG}/${topic}`, headers, body)).status).toBe(403);

    expect((await keep(topic)).body.data).toEqual({ topicId: topic, subjectId: MATH, name: 'Derivadas', state: 'active', version: 1, reviewedAt: NOW.toISOString() });
    expect((await keep(topic)).status).toBe(409);
    const race = await Promise.all([keep(topic, { expectedVersion: 1, name: 'Derivada' }), keep(topic, { expectedVersion: 1, name: 'La derivada' })]);
    expect(race.map((reply) => reply.status).sort((a, b) => a - b)).toEqual([200, 409]);
    const created = await Promise.all([keep(`${topic}-new`), keep(`${topic}-new`)]);
    expect(created.map((reply) => reply.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect((await keep(`${topic}-none`, { expectedVersion: 3 })).status).toBe(409);
    for (const change of [{ name: ' \t' }, { subjectId: 'subject-unknown' }]) expect((await keep(`${topic}-bad`, change)).status).toBe(422);
    expect((await keep(topic, { expectedVersion: 2, subjectId: PHYSICS })).status).toBe(422);
  });

  it('lists the active topics of a subject by name and pages them', async () => {
    const subjectId = 'subject-example-03';
    for (const [i, name] of ['Óptica', 'algebra', 'Zeta', 'Álgebra', 'Alto'].entries()) await keep(`${topic}-${i}`, { subjectId, name });
    await keep(`${topic}-5`, { subjectId, name: 'Antiguo', state: 'retired' });
    await keep(`${topic}-6`, { name: 'De otra asignatura' });

    const names: string[] = [];
    let cursor = '';
    do {
      const { items, page } = (await topics(`subjectId=${subjectId}&limit=2${cursor}`)).body.data as Page;
      names.push(...items.map((item) => item.name));
      cursor = page.nextCursor ? `&cursor=${encodeURIComponent(page.nextCursor)}` : '';
    } while (cursor);
    expect(names).toEqual(['algebra', 'Álgebra', 'Alto', 'Óptica', 'Zeta']);
    expect(((await topics(`subjectId=${subjectId}&state=retired`)).body.data as Page).items.map((item) => item.name)).toEqual(['Antiguo']);
    expect((await topics('subjectId=subject-unknown')).status).toBe(422);
  });

  it('rejects a cursor of another listing or altered by hand', async () => {
    const subjectId = 'subject-example-04';
    await keep(`${topic}-a`, { subjectId });
    await keep(`${topic}-b`, { subjectId });
    const { page } = (await topics(`subjectId=${subjectId}&limit=1`)).body.data as Page;
    expect((await topics(`subjectId=${MATH}&cursor=${page.nextCursor}`)).status).toBe(422);
    const [listing] = JSON.parse(Buffer.from(page.nextCursor ?? '', 'base64url').toString()) as [string];
    for (const position of ['', 'only', 'a\n\0', '\ud800\nb']) {
      const forged = Buffer.from(JSON.stringify([listing, position])).toString('base64url');
      expect((await topics(`subjectId=${subjectId}&cursor=${forged}`)).status, JSON.stringify(position)).toBe(422);
    }
  });
});
