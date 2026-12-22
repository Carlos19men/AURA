import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { validEvaluationId } from './academic-reader.js';
import { contract, validator } from '../contracts.js';
import { Fault } from '../shared/http.js';
import { freeWindows, type Interval } from './availability.js';
import type { Assessment, Schedule } from './planner.js';

// A reader is already scoped to the verified student and period. It accepts no client-supplied URL.
export type Reader = {
  agenda(query: { periodId: string; from: string; to: string }): Promise<unknown>;
  evaluation(id: string): Promise<unknown>;
  cancel?(): void;
};
export type Selection = Omit<Schedule, 'assessments'> & {
  assessments: Pick<Assessment, 'evaluationId' | 'topic' | 'difficulty' | 'mastery'>[];
};

type Result<T> = { data: T; meta: { generatedAt: string; completeness: string; missingFields: string[] } };
type Source = { sourceId: string; version: number };
type Evaluation = {
  evaluationId: string;
  periodId: string;
  dueAt: string;
  state: string;
  weightPercent: number | null;
  version: number;
  source: Source;
};
type Agenda = {
  periodId: string;
  classes: { classId: string; startAt: string; endAt: string; source: Source }[];
  evaluations: Evaluation[];
};

const read = (file: string) =>
  JSON.parse(readFileSync(new URL('../../../../contracts/' + file, import.meta.url), 'utf8'));
const api = read('grupo1/syncacademia.openapi.json');
function response<T>(path: string) {
  const get = api.paths['/api/v1/syncacademia/' + path].get;
  return validator<Result<T>>(
    get.responses['200'].content['application/json'].schema,
    api.components.schemas,
  );
}
const agenda = response<Agenda>('agenda');
const evaluation = response<Evaluation>('evaluaciones/{evaluationId}');
export const validSchedule = contract<Schedule>('chronostudy', 'Schedule');

// The internal preview takes personal preferences. Academic fields come from the provider.
// Public POST bodies still require the unmodified Schedule schema.
const schemas = read('grupo3/chronostudy.openapi.json').components.schemas;
const validSelection = validator<Selection>(schemas.Schedule, {
  ...schemas,
  Assessment: { ...schemas.Assessment, required: ['evaluationId', 'topic', 'difficulty', 'mastery'] },
});
const maxAge = 15 * 60_000;
function requireFresh(instant: number, now: number) {
  const age = now - instant;
  if (!(age >= 0 && age <= maxAge)) throw new Fault(409, 'REFRESH_SCHEDULE');
}

async function current<T>(
  query: () => Promise<unknown>,
  validate: (value: unknown) => value is Result<T>,
  now?: number,
) {
  let value;
  try {
    value = await query();
  } catch (error) {
    if (error instanceof Fault && [401, 403, 404, 409, 429].includes(error.status)) throw error;
    throw new Fault(503, 'MANUAL_ENTRY_AVAILABLE');
  }
  if (!validate(value)) throw new Fault(503, 'INVALID_PROVIDER_RESPONSE');
  const { meta } = value;
  if (meta.completeness !== 'complete' || meta.missingFields.length) throw new Fault(409, 'REFRESH_SCHEDULE');
  requireFresh(Date.parse(meta.generatedAt), now ?? Date.now());
  return value;
}

function fields(exam: Evaluation) {
  return {
    evaluationId: exam.evaluationId,
    dueAt: new Date(exam.dueAt).toISOString(),
    weightPercent: exam.weightPercent,
    version: exam.version,
    sourceId: exam.source.sourceId,
    sourceVersion: exam.source.version,
  };
}

export async function readSnapshot(
  input: Selection,
  reader: Reader,
  now?: number,
  mode: 'preview' | 'confirm' = 'confirm',
) {
  if (
    !validSelection(input) ||
    input.source !== 'syncacademia' ||
    !input.periodId.trim() ||
    input.assessments.some((a) => !validEvaluationId(a.evaluationId) || !a.topic.trim()) ||
    new Set(input.assessments.map((a) => a.evaluationId)).size !== input.assessments.length
  )
    throw new Fault(422, 'INVALID_SCHEDULE');
  const { periodId, windows, busy, minimumMinutes, assessments } = input;
  let oldest = Date.parse(input.asOf);
  requireFresh(oldest, now ?? Date.now());
  freeWindows(windows, busy, minimumMinutes, now ?? Date.now());
  const from = new Date(Math.min(...windows.map((s) => Date.parse(s.start)))).toISOString();
  const to = new Date(Math.max(...windows.map((s) => Date.parse(s.end)))).toISOString();
  const list = await current(() => reader.agenda({ periodId, from, to }), agenda, now);
  const { data } = list;
  if (data.periodId !== periodId) throw new Fault(409, 'PERIOD_CHANGED');
  oldest = Math.min(oldest, Date.parse(list.meta.generatedAt));
  const classes: Interval[] = data.classes.map((c) => ({ start: c.startAt, end: c.endAt }));
  if (classes.some((c) => !(Date.parse(c.start) < Date.parse(c.end))))
    throw new Fault(503, 'INVALID_PROVIDER_RESPONSE');

  const selected = assessments.map(({ evaluationId }) => {
    const matches = data.evaluations.filter((e) => e.evaluationId === evaluationId);
    if (matches.length > 1) throw new Fault(409, 'AMBIGUOUS_ASSESSMENT');
    return { evaluationId, listed: matches[0] };
  });

  async function resolveExam({ evaluationId, listed }: (typeof selected)[number]) {
    let exam = listed;
    // Previews can use the agenda. Confirmed submissions recheck each selected ID.
    if (!listed || mode === 'confirm') {
      const detail = await current(() => reader.evaluation(evaluationId), evaluation, now);
      oldest = Math.min(oldest, Date.parse(detail.meta.generatedAt));
      exam = detail.data;
      if (
        listed &&
        (listed.periodId !== exam.periodId ||
          listed.state !== exam.state ||
          !isDeepStrictEqual(fields(listed), fields(exam)))
      )
        throw new Fault(409, 'RECONFIRM_ASSESSMENT');
    }
    if (
      !exam ||
      exam.periodId !== periodId ||
      exam.evaluationId !== evaluationId ||
      exam.state !== 'scheduled' ||
      !(Date.parse(exam.dueAt) > Date.parse(input.asOf))
    )
      throw new Fault(409, 'RECONFIRM_ASSESSMENT');
    return fields(exam);
  }

  // Keep the request order for the confirmation stamp. Never start another group after a failure.
  const exams: ReturnType<typeof fields>[] = [];
  const concurrency = 3;
  try {
    for (let i = 0; i < selected.length; i += concurrency) {
      exams.push(...(await Promise.all(selected.slice(i, i + concurrency).map(resolveExam))));
    }
  } catch (error) {
    reader.cancel?.();
    throw error;
  }
  requireFresh(oldest, now ?? Date.now());
  // Bind confirmation to scheduling inputs and their versions, never to a transient request ID.
  const occurrences = data.classes
    .map((c) =>
      JSON.stringify([
        c.classId,
        Date.parse(c.startAt),
        Date.parse(c.endAt),
        c.source.sourceId,
        c.source.version,
      ]),
    )
    .sort();
  const stamp = createHash('sha256')
    .update(JSON.stringify([periodId, occurrences, exams]))
    .digest('hex');
  return { periodId, classes, exams, stamp, oldest, generatedAt: Date.parse(list.meta.generatedAt) };
}

export type AcademicSnapshot = Awaited<ReturnType<typeof readSnapshot>>;

export function checkSnapshot(schedule: Schedule, snapshot: AcademicSnapshot, now: number) {
  requireFresh(snapshot.oldest, now);
  if (snapshot.periodId !== schedule.periodId || snapshot.exams.length !== schedule.assessments.length)
    throw new Fault(409, 'RECONFIRM_ASSESSMENT');
  for (const [index, item] of schedule.assessments.entries()) {
    const exam = snapshot.exams[index];
    if (
      !exam ||
      exam.evaluationId !== item.evaluationId ||
      Date.parse(exam.dueAt) !== Date.parse(item.dueAt) ||
      exam.weightPercent !== item.weightPercent
    )
      throw new Fault(409, 'RECONFIRM_ASSESSMENT');
  }
}

export async function linkedAvailability(schedule: Schedule, reader: Reader, now?: number) {
  if (!validSchedule(schedule)) throw new Fault(422, 'INVALID_SCHEDULE');
  const snapshot = await readSnapshot(schedule, reader, now);
  checkSnapshot(schedule, snapshot, now ?? Date.now());
  return freeWindows(
    schedule.windows,
    [...schedule.busy, ...snapshot.classes],
    schedule.minimumMinutes,
    now ?? Date.now(),
  );
}

export type AcademicReference = {
  generatedAt: number;
  exams: { evaluationId: string; version: number }[];
};

type Mapping = { ownerId: string; resourceId: string; type: string; periodId: string; evaluationId?: string };
type Notice = {
  type: string;
  eventId: string;
  resourceId: string;
  resourceVersion: number;
  data: { ownerId: string | null };
};
type Notices = {
  versions: Map<string, Mapping & { version: number; receivedAt: number }>;
  seen: Map<string, number>;
};

const evaluationChanged = 'syncacademia.evaluacion.actualizada.v1';
const events = read('grupo3/grupo3.asyncapi.json').components.schemas;
const validEvent: (input: unknown) => input is Notice = validator<Notice>(
  { oneOf: Object.values(events) },
  events,
);

// In-memory test of the proposed subscriptions. Always fetch a current agenda after restart.
export class ChangeTracker {
  private readonly notices = new Map<string, Notices>();

  forget(ownerId: string) {
    this.notices.delete(ownerId);
  }

  invalidates(event: unknown, mapping: Mapping | null, now = Date.now()) {
    if (
      !mapping?.ownerId.trim() ||
      !mapping.periodId?.trim() ||
      !validEvent(event) ||
      mapping.resourceId !== event.resourceId ||
      mapping.type !== event.type ||
      (event.type === evaluationChanged && !mapping.evaluationId?.trim()) ||
      (event.data.ownerId !== null && event.data.ownerId !== mapping.ownerId)
    )
      return false;
    const { ownerId } = mapping;
    const records: Notices = this.notices.get(ownerId) ?? { versions: new Map(), seen: new Map() };
    this.notices.set(ownerId, records);
    const { versions, seen } = records;
    for (const [id, expiry] of seen) if (expiry <= now) seen.delete(id);
    if (seen.has(event.eventId)) return false;
    seen.set(event.eventId, now + 7 * 86400_000);
    const key = JSON.stringify([event.type, event.resourceId]);
    if (event.resourceVersion <= (versions.get(key)?.version ?? 0)) return false;
    versions.set(key, { ...mapping, version: event.resourceVersion, receivedAt: now });
    return true;
  }

  stale(ownerId: string, periodId: string, reference?: AcademicReference) {
    const records = this.notices.get(ownerId);
    if (!reference || !records) return false;
    for (const notice of records.versions.values()) {
      if (notice.periodId !== periodId) continue;
      if (notice.type === evaluationChanged) {
        if (reference.exams.some((e) => e.evaluationId === notice.evaluationId && e.version < notice.version))
          return true;
      } else if (reference.generatedAt < notice.receivedAt) return true;
    }
    return false;
  }
}
