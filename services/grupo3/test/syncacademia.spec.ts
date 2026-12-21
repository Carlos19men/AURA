import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { linkedAvailability, ChangeTracker } from '../src/chronostudy/syncacademia.js';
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
    const known = { ownerId: 'student', resourceId: event.resourceId, type: event.type };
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
  const known = { ownerId: 'student', resourceId: event.resourceId, type: event.type };
  const tracker = new ChangeTracker();
  expect(tracker.invalidates({ ...event, producer: 'unverified' }, known, now)).toBe(false);
  expect(tracker.invalidates({ ...event, schemaVersion: 2 }, known, now)).toBe(false);
  expect(tracker.invalidates(event, known, now)).toBe(true);
});
