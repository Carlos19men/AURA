import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { academicReader, type AcademicGet } from '../src/chronostudy/academic-reader.js';
import { linkedAvailability, ChangeTracker, readSnapshot } from '../src/chronostudy/syncacademia.js';
import { StudyPlanner, type Schedule } from '../src/chronostudy/planner.js';
import { Fault } from '../src/shared/http.js';

const read = (file: string) =>
  JSON.parse(readFileSync(new URL('../../../contracts/' + file, import.meta.url), 'utf8'));
const api = read('grupo1/syncacademia.openapi.json');
const events = read('grupo3/grupo3.asyncapi.json').components.messages;
const fixture = (path: string) =>
  structuredClone(
    api.paths['/api/v1/syncacademia/' + path].get.responses['200'].content['application/json'].example,
  );
const now = Date.parse('2026-12-06T10:00:00-04:00');
const at = (hour: number) => new Date(now + hour * 3_600_000).toISOString();
const schedule: Schedule = {
  source: 'syncacademia',
  periodId: 'period-example-01',
  asOf: at(0),
  minimumMinutes: 25,
  windows: [{ start: at(2), end: at(5) }],
  busy: [{ start: at(3), end: at(4) }],
  assessments: [
    {
      evaluationId: 'eval-example-01',
      topic: 'Topic',
      dueAt: '2026-12-11T16:00:00-04:00',
      weightPercent: 20,
      difficulty: 3,
      mastery: 2,
    },
  ],
};

function sample() {
  const agenda = fixture('agenda');
  const exam = fixture('evaluaciones/{evaluationId}');
  exam.data.weightPercent = 20;
  agenda.data.evaluations = [];
  agenda.data.classes = [
    {
      classId: 'example',
      subjectId: 's1',
      courseOfferingId: null,
      title: 'Class',
      startAt: at(2.5),
      endAt: at(4),
      teacher: null,
      room: null,
      modality: 'online',
      source: exam.data.source,
    },
  ];
  const reader = { agenda: vi.fn(async () => agenda), evaluation: vi.fn(async () => exam) };
  return { agenda, exam, reader };
}

it('combines overlapping personal and academic time using only the required lookup fields', async () => {
  const { reader } = sample();
  const before = structuredClone(schedule);
  const free = await linkedAvailability(schedule, reader, now);
  expect(reader.agenda).toHaveBeenCalledWith({ periodId: schedule.periodId, from: at(2), to: at(5) });
  expect(reader.evaluation).toHaveBeenCalledWith('eval-example-01');
  expect(free).toEqual([
    { start: at(2), end: at(2.5) },
    { start: at(4), end: at(5) },
  ]);
  expect(schedule).toEqual(before);
});

it('requires a fresh authorized read and confirmation after 15 minutes', async () => {
  const { agenda, reader } = sample();
  agenda.meta.generatedAt = new Date(now - 900_001).toISOString();
  await expect(linkedAvailability(schedule, reader, now)).rejects.toMatchObject({ status: 409 });
  expect(reader.evaluation).not.toHaveBeenCalled();
  agenda.meta.generatedAt = new Date(now - 900_000).toISOString();
  await expect(linkedAvailability(schedule, reader, now)).resolves.toHaveLength(2);
  expect(reader.agenda).toHaveBeenCalledTimes(2);
});

it.each([null, 0, 12.5, 25])('does not silently reinterpret the unagreed weight %s', async (weight) => {
  const { reader, exam } = sample();
  exam.data.weightPercent = weight;
  await expect(linkedAvailability(schedule, reader, now)).rejects.toMatchObject({ status: 409 });
});

it('rejects a partial agenda, wrong period, changed date or cancelled assessment', async () => {
  const { agenda, exam, reader } = sample();
  agenda.meta.completeness = 'partial';
  await expect(linkedAvailability(schedule, reader, now)).rejects.toMatchObject({ status: 409 });
  agenda.meta.completeness = 'complete';
  agenda.data.periodId = 'another-period';
  await expect(linkedAvailability(schedule, reader, now)).rejects.toMatchObject({ status: 409 });
  agenda.data.periodId = schedule.periodId;
  exam.data.dueAt = at(6);
  await expect(linkedAvailability(schedule, reader, now)).rejects.toMatchObject({ status: 409 });
  exam.data.dueAt = schedule.assessments[0]!.dueAt;
  exam.data.state = 'cancelled';
  await expect(linkedAvailability(schedule, reader, now)).rejects.toMatchObject({ status: 409 });
});

it('stops on access denial and offers separate manual entry after an outage', async () => {
  const { reader } = sample();
  reader.agenda.mockRejectedValueOnce(new Fault(403, 'DENIED'));
  await expect(linkedAvailability(schedule, reader, now)).rejects.toMatchObject({ status: 403 });
  reader.agenda.mockRejectedValueOnce(new Error('Unavailable'));
  await expect(linkedAvailability(schedule, reader, now)).rejects.toMatchObject({
    status: 503,
    code: 'MANUAL_ENTRY_AVAILABLE',
  });
  expect(reader.evaluation).not.toHaveBeenCalled();
  const plan = new StudyPlanner().create({ ...schedule, source: 'manual' }, now);
  expect(plan.sessions.length).toBeGreaterThan(0);
  expect(reader.agenda).toHaveBeenCalledTimes(2);
});

it.each(['event_01', 'event_02', 'event_04'])(
  'requires verified mapping and ignores duplicate and older %s notices',
  (name) => {
    const event = { ...events[name].examples[0].payload, resourceVersion: 2 };
    const known = {
      ownerId: 'student',
      periodId: 'term',
      evaluationId: 'e1',
      resourceId: event.resourceId,
      type: event.type,
    };
    const tracker = new ChangeTracker();
    expect(tracker.invalidates(event, null, now)).toBe(false);
    expect(tracker.invalidates(event, { ...known, resourceId: 'wrong' }, now)).toBe(false);
    expect(tracker.invalidates({ ...event, data: { ...event.data, ownerId: 'another' } }, known, now)).toBe(
      false,
    );
    expect(tracker.invalidates(event, known, now)).toBe(true);
    expect(tracker.invalidates(event, known, now + 100)).toBe(false);
    const notice = (eventId: string, resourceVersion: number) => ({ ...event, eventId, resourceVersion });
    expect(tracker.invalidates(notice('old', 1), known, now + 200)).toBe(false);
    expect(tracker.invalidates(notice('skip', 5), known, now + 300)).toBe(true);
    expect(tracker.invalidates(notice('late', 4), known, now + 400)).toBe(false);
    expect(tracker.invalidates(notice('skip', 6), known, now + 600)).toBe(false);
    expect(tracker.invalidates(notice('skip', 6), known, now + 7 * 86400_000 + 300)).toBe(true);
  },
);

it('does not request data for expired input or accept unsigned resource hints as a mapping', async () => {
  const { reader } = sample();
  await expect(linkedAvailability({ ...schedule, asOf: at(-1) }, reader, now)).rejects.toMatchObject({
    status: 409,
  });
  expect(reader.agenda).not.toHaveBeenCalled();
  const event = events.event_02.examples[0].payload;
  const known = {
    ownerId: 'student',
    periodId: 'term',
    evaluationId: 'e1',
    resourceId: event.resourceId,
    type: event.type,
  };
  const tracker = new ChangeTracker();
  expect(tracker.invalidates({ ...event, producer: 'unverified' }, known, now)).toBe(false);
  expect(tracker.invalidates({ ...event, schemaVersion: 2 }, known, now)).toBe(false);
  expect(tracker.invalidates(event, known, now)).toBe(true);
});

const planner = new StudyPlanner();
const selection = (ids: string[]) => ({
  ...schedule,
  assessments: ids.map((evaluationId) => ({ evaluationId, topic: 'Topic', difficulty: 3, mastery: 2 })),
});

it('previews original decimal and zero weights without scheduling an unknown weight', async () => {
  const { reader, agenda, exam } = sample();
  agenda.data.evaluations = [12.5, 0, null].map((weightPercent, index) => ({
    ...exam.data,
    evaluationId: 'e' + index,
    weightPercent,
  }));
  const before = structuredClone(agenda);
  const input = selection(['e0', 'e1', 'e2']);
  const result = await planner.previewLinked(input, reader, new Map(), now);
  expect(result.plan?.effort.map((item) => item.estimatedMinutes)).toEqual([60, 25]);
  expect(result.weights).toEqual([
    { evaluationId: 'e0', official: 12.5, effective: 12.5 },
    { evaluationId: 'e1', official: 0, effective: 0 },
    { evaluationId: 'e2', official: null, effective: null },
  ]);
  expect(result.pending).toEqual(['e2']);
  expect(result.plan?.sessions.some((s) => s.evaluationId === 'e2')).toBe(false);
  expect(reader.evaluation).not.toHaveBeenCalled();
  expect(agenda).toEqual(before);
});

it('keeps a personal estimate separate and produces no plan when all weights are missing', async () => {
  const { reader, agenda, exam } = sample();
  agenda.data.evaluations = [{ ...exam.data, weightPercent: null }];
  const id = exam.data.evaluationId;
  const input = selection([id]);
  const empty = await planner.previewLinked(input, reader, new Map(), now);
  expect(empty.plan).toBeNull();
  expect(empty.pending).toEqual([id]);
  const estimated = await planner.previewLinked(input, reader, new Map([[id, 12.5]]), now);
  expect(estimated.weights).toEqual([{ evaluationId: id, official: null, effective: 12.5 }]);
  expect(estimated.plan?.effort[0]?.estimatedMinutes).toBe(60);
  expect(agenda.data.evaluations[0].weightPercent).toBeNull();
  agenda.data.evaluations[0].weightPercent = 0;
  const zero = await planner.previewLinked(input, reader, new Map([[id, 65]]), now);
  expect(zero.weights[0]).toEqual({ evaluationId: id, official: 0, effective: 0 });
  expect(zero.plan?.effort[0]?.estimatedMinutes).toBe(25);
});

it.each([-1, 100.1, Number.NaN, Infinity])('rejects invalid personal weight %s', async (value) => {
  const { reader, exam } = sample();
  exam.data.weightPercent = null;
  await expect(
    planner.previewLinked(
      selection([exam.data.evaluationId]),
      reader,
      new Map([[exam.data.evaluationId, value]]),
      now,
    ),
  ).rejects.toMatchObject({ status: 422 });
});

it('reads missing evaluations only and stops if the agenda is ambiguous or the identity mismatches', async () => {
  const { reader, agenda, exam } = sample();
  agenda.data.evaluations = [{ ...exam.data, evaluationId: 'inline' }];
  const input = selection(['inline', exam.data.evaluationId]);
  const preview = await planner.previewLinked(input, reader, new Map(), now);
  expect(preview.plan?.effort).toHaveLength(2);
  expect(reader.evaluation).toHaveBeenCalledExactlyOnceWith(exam.data.evaluationId);
  agenda.data.evaluations.push(agenda.data.evaluations[0]);
  await expect(planner.previewLinked(input, reader, new Map(), now)).rejects.toMatchObject({ status: 409 });
  agenda.data.evaluations.pop();
  exam.data.evaluationId = 'unrelated';
  await expect(planner.previewLinked(input, reader, new Map(), now)).rejects.toMatchObject({ status: 409 });
});

it('binds a preview to academic versions and class times without including fresh request IDs', async () => {
  const { reader, agenda, exam } = sample();
  const input = selection([exam.data.evaluationId]);
  const run = async () => (await planner.previewLinked(input, reader, new Map(), now)).stamp;
  const initial = await run();
  expect(initial).toBeTruthy();
  agenda.meta.requestId = 'updated';
  expect(await run()).toBe(initial);
  exam.data.version++;
  const changed = await run();
  expect(changed).not.toBe(initial);
  agenda.data.classes[0].endAt = at(4.25);
  expect(await run()).not.toBe(changed);
});

it('rechecks the detail on submission and rejects inconsistent agenda and detail versions', async () => {
  const { reader, agenda, exam } = sample();
  agenda.data.evaluations = [{ ...exam.data, version: exam.data.version + 1 }];
  await expect(linkedAvailability(schedule, reader, now)).rejects.toMatchObject({ status: 409 });
  expect(reader.evaluation).toHaveBeenCalledExactlyOnceWith(exam.data.evaluationId);
});

it.each(['event_01', 'event_04'])(
  'scopes a %s notice to a mapped student and period until re-read',
  (name) => {
    const tracker = new ChangeTracker();
    const event = events[name].examples[0].payload;
    const mapping = { ownerId: 'student', periodId: 'term', resourceId: event.resourceId, type: event.type };
    const snapshot = { generatedAt: now - 10, exams: [] };
    expect(tracker.invalidates(event, mapping, now)).toBe(true);
    expect(tracker.stale('student', 'term', snapshot)).toBe(true);
    expect(tracker.stale('other', 'term', snapshot)).toBe(false);
    expect(tracker.stale('student', 'other', snapshot)).toBe(false);
    expect(tracker.stale('student', 'term', undefined)).toBe(false);
    expect(tracker.stale('student', 'term', { ...snapshot, generatedAt: now + 10 })).toBe(false);
  },
);

it('marks only an explicitly mapped, older assessment version as stale', () => {
  const tracker = new ChangeTracker();
  const event = { ...events.event_02.examples[0].payload, resourceVersion: 2 };
  const mapping = {
    ownerId: 'student',
    periodId: 'term',
    evaluationId: 'e1',
    resourceId: event.resourceId,
    type: event.type,
  };
  const snapshot = (evaluationId: string, version: number) => ({
    generatedAt: now - 1,
    exams: [{ evaluationId, version }],
  });
  expect(tracker.invalidates(event, mapping, now)).toBe(true);
  expect(tracker.stale('student', 'term', snapshot('e1', 1))).toBe(true);
  expect(tracker.stale('student', 'term', snapshot('e1', 2))).toBe(false);
  expect(tracker.stale('student', 'term', snapshot('e2', 1))).toBe(false);
  expect(tracker.stale('student', 'other', snapshot('e1', 1))).toBe(false);
});

it('does not consume a notice until both the period and assessment are verified', () => {
  const tracker = new ChangeTracker();
  const event = events.event_02.examples[0].payload;
  const mapping = {
    ownerId: 'student',
    periodId: 'term',
    evaluationId: 'e1',
    resourceId: event.resourceId,
    type: event.type,
  };
  expect(tracker.invalidates(event, { ...mapping, periodId: '' }, now)).toBe(false);
  expect(tracker.invalidates(event, { ...mapping, evaluationId: undefined }, now)).toBe(false);
  expect(tracker.invalidates(event, mapping, now)).toBe(true);
});

it('keeps a confirmation across a reordered list and equivalent UTC timestamps', async () => {
  const { reader, agenda, exam } = sample();
  agenda.data.classes.push({ ...agenda.data.classes[0], classId: 'another' });
  const run = async () =>
    (await planner.previewLinked(selection([exam.data.evaluationId]), reader, new Map(), now)).stamp;
  const before = await run();
  agenda.data.classes.reverse();
  agenda.data.classes[0].startAt = '2026-12-06T12:30:00-04:00';
  exam.data.dueAt = new Date(exam.data.dueAt).toISOString();
  expect(await run()).toBe(before);
});

it('rejects ambiguous path IDs before disclosing the time range', async () => {
  const { reader } = sample();
  await expect(planner.previewLinked(selection(['..']), reader, new Map(), now)).rejects.toMatchObject({
    status: 422,
  });
  expect(reader.agenda).not.toHaveBeenCalled();
});

it('keeps incomplete or invalid provider responses out of the plan', async () => {
  const { reader, agenda, exam } = sample();
  agenda.meta.missingFields = ['classes'];
  await expect(linkedAvailability(schedule, reader, now)).rejects.toMatchObject({ status: 409 });
  agenda.meta.missingFields = [];
  delete exam.data.source;
  await expect(linkedAvailability(schedule, reader, now)).rejects.toMatchObject({
    status: 503,
    code: 'INVALID_PROVIDER_RESPONSE',
  });
});

it('avoids returning an oversized list if G1 splits a long study window', async () => {
  const { reader, agenda, exam } = sample();
  const input = {
    ...selection([exam.data.evaluationId]),
    busy: [],
    minimumMinutes: 15,
    windows: [{ start: at(1), end: at(601) }],
  };
  agenda.data.classes = Array.from({ length: 1100 }, (_, i) => ({
    ...agenda.data.classes[0],
    classId: String(i),
    startAt: at(1.25 + i / 2),
    endAt: at(1.5 + i / 2),
  }));
  await expect(planner.previewLinked(input, reader, new Map(), now)).rejects.toMatchObject({
    status: 422,
    code: 'TOO_MANY_FREE_WINDOWS',
  });
});

it.each([
  [2900, 1200, 2200],
  [2999, 2999, 2999],
])(
  'fits an agenda and three slow details in the write budget without reordering assessments, case %#',
  async (a, b, c) => {
    vi.useFakeTimers({ now });
    try {
      const { agenda, exam } = sample();
      const calls: Array<[string, number]> = [];
      const delays = new Map([
        ['a', a],
        ['b', b],
        ['c', c],
      ]);
      const read: AcademicGet = async (path) => {
        const id = path.includes('/agenda?') ? 'agenda' : path.split('/').pop()!;
        calls.push([id, Date.now() - now]);
        await new Promise((resolve) => setTimeout(resolve, delays.get(id) ?? a));
        return Response.json(
          id === 'agenda' ? agenda : { ...exam, data: { ...exam.data, evaluationId: id } },
        );
      };
      const work = readSnapshot(selection(['a', 'b', 'c']), academicReader(read)).then(
        (s) => ({ ids: s.exams.map((e) => e.evaluationId), elapsed: Date.now() - now }),
        (e) => ({ code: e.code }),
      );
      await vi.advanceTimersByTimeAsync(10000);
      expect(await work).toEqual({ ids: ['a', 'b', 'c'], elapsed: a * 2 });
      expect(calls).toEqual([
        ['agenda', 0],
        ['a', a],
        ['b', a],
        ['c', a],
      ]);
    } finally {
      vi.useRealTimers();
    }
  },
);

it('limits simultaneous reads and cancels outstanding details when permission is denied', async () => {
  const { agenda } = sample();
  const ids: string[] = [];
  const signals: AbortSignal[] = [];
  const reader = academicReader(async (path, init) => {
    if (path.includes('/agenda?')) return Response.json(agenda);
    const id = path.split('/').pop()!;
    ids.push(id);
    if (id === 'a') return new Response(null, { status: 403 });
    signals.push(init.signal!);
    return new Promise(() => {});
  });
  await expect(readSnapshot(selection(['a', 'b', 'c', 'd']), reader, now)).rejects.toMatchObject({
    status: 403,
  });
  expect(ids).toEqual(['a', 'b', 'c']);
  expect(signals.map((s) => s.aborted)).toEqual([true, true]);
});

it('bounds larger batches by eight seconds including all prior reads', async () => {
  vi.useFakeTimers({ now });
  try {
    const { agenda, exam } = sample();
    const transport = vi.fn<AcademicGet>(async (path) => {
      await new Promise((resolve) => setTimeout(resolve, 2900));
      const id = path.split('/').pop()!;
      return Response.json(
        path.includes('/agenda?') ? agenda : { ...exam, data: { ...exam.data, evaluationId: id } },
      );
    });
    const check = expect(
      readSnapshot(selection(['a', 'b', 'c', 'd']), academicReader(transport)),
    ).rejects.toMatchObject({ status: 503, code: 'MANUAL_ENTRY_AVAILABLE' });
    await vi.advanceTimersByTimeAsync(7999);
    expect(transport).toHaveBeenCalledTimes(5);
    const last = transport.mock.calls.at(-1)![1].signal!;
    expect(last.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await check;
    expect(last.aborted).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
