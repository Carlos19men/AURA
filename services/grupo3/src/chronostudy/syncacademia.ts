import { readFileSync } from 'node:fs';
import { contract, validator } from '../contracts.js';
import { Fault } from '../shared/http.js';
import { freeWindows } from './availability.js';
import type { Schedule } from './planner.js';

// Proposal only. A-01 and A-02 must define the authenticated adapter and its time budget.
// A scoped reader must be bound to the verified student before this boundary.
type Reader = {
  agenda(query: { periodId: string; from: string; to: string }): Promise<unknown>;
  evaluation(id: string): Promise<unknown>;
};
type Result<T> = { data: T; meta: { generatedAt: string; completeness: string; missingFields: string[] } };
type Agenda = { periodId: string; classes: { startAt: string; endAt: string }[] };
type Evaluation = {
  evaluationId: string;
  periodId: string;
  dueAt: string;
  state: string;
  weightPercent: number | null;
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
const validSchedule = contract<Schedule>('chronostudy', 'Schedule');
const maxAge = 15 * 60_000;

async function current<T>(
  query: () => Promise<unknown>,
  validate: (value: unknown) => value is Result<T>,
  now: number,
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
  const age = now - Date.parse(meta.generatedAt);
  if (meta.completeness !== 'complete' || meta.missingFields.length || !(age >= 0 && age <= maxAge)) {
    throw new Fault(409, 'REFRESH_SCHEDULE');
  }
  return value.data;
}

// A comparison can reject a stale confirmation. It cannot create or change a saved plan.
export async function linkedAvailability(schedule: Schedule, reader: Reader, now = Date.now()) {
  if (!validSchedule(schedule) || schedule.source !== 'syncacademia')
    throw new Fault(422, 'INVALID_SCHEDULE');
  const { periodId, windows, busy, minimumMinutes, assessments } = schedule;
  const age = now - Date.parse(schedule.asOf);
  if (!(age >= 0 && age <= maxAge)) throw new Fault(409, 'REFRESH_SCHEDULE');
  const from = new Date(Math.min(...windows.map((s) => Date.parse(s.start)))).toISOString();
  const to = new Date(Math.max(...windows.map((s) => Date.parse(s.end)))).toISOString();
  // Reject malformed intervals or horizons outside the 31-day budget before any read.
  freeWindows(windows, busy, minimumMinutes, now);
  const snapshot = await current(() => reader.agenda({ periodId, from, to }), agenda, now);
  if (snapshot.periodId !== periodId) throw new Fault(409, 'PERIOD_CHANGED');
  for (const item of assessments) {
    const exam = await current(() => reader.evaluation(item.evaluationId), evaluation, now);
    if (
      exam.periodId !== periodId ||
      exam.evaluationId !== item.evaluationId ||
      exam.state !== 'scheduled' ||
      Date.parse(exam.dueAt) !== Date.parse(item.dueAt) ||
      exam.weightPercent !== item.weightPercent
    ) {
      throw new Fault(409, 'RECONFIRM_ASSESSMENT');
    }
  }
  const classes = snapshot.classes.map((c) => ({ start: c.startAt, end: c.endAt }));
  return freeWindows(windows, [...busy, ...classes], minimumMinutes, now);
}

type Mapping = { ownerId: string; resourceId: string; type: string };
type Notice = {
  type: string;
  eventId: string;
  resourceId: string;
  resourceVersion: number;
  data: { ownerId: string | null };
};
const events = read('grupo3/grupo3.asyncapi.json').components.schemas;
const validEvent: (input: unknown) => input is Notice = validator<Notice>(
  { oneOf: Object.values(events) },
  events,
);

// In-memory test of the proposed subscriptions. Always fetch a current agenda after restart.
export class ChangeTracker {
  private readonly versions = new Map<string, number>();
  private readonly seen = new Map<string, number>();

  invalidates(event: unknown, mapping: Mapping | null, now = Date.now()) {
    if (
      !mapping?.ownerId ||
      !validEvent(event) ||
      mapping.resourceId !== event.resourceId ||
      mapping.type !== event.type ||
      (event.data.ownerId !== null && event.data.ownerId !== mapping.ownerId)
    )
      return false;
    for (const [key, expiry] of this.seen) if (expiry <= now) this.seen.delete(key);
    const id = JSON.stringify([mapping.ownerId, event.eventId]);
    const key = JSON.stringify([mapping.ownerId, event.type, event.resourceId]);
    if (this.seen.has(id)) return false;
    this.seen.set(id, now + 7 * 86400_000);
    if (event.resourceVersion <= (this.versions.get(key) ?? 0)) return false;
    this.versions.set(key, event.resourceVersion);
    return true;
  }
}
