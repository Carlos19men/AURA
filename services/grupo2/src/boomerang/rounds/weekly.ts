import type { Jobs } from '../../operations/jobs.js';
import { policies, week } from '../../operations/model.js';
import type { Clock } from '../../shared/clock.js';
import { type Prepare, reserveRound } from './admission.js';
import { weekOf } from './candidates.js';

// Delegated subjects cannot contain whitespace. No HTTP caller can own this job.
const owner = 'internal boomerang scheduler';
const kind = 'boomerang_iniciar_ronda';

// Offset from Monday at 00:00 in Caracas. A zero offset is a valid schedule.
export function parseWeeklySchedule(value: string | undefined) {
  if (value === undefined || value === '') return null;
  const match = /^([1-7])@([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) throw new Error('GRUPO2_WEEKLY_ROUND must be D@HH:mm (1=Monday, 7=Sunday, Caracas)');
  const [, day, hour, minute] = match;
  return (((Number(day) - 1) * 24 + Number(hour)) * 60 + Number(minute)) * 60_000;
}

const plannedAt = (monday: string, offset: number) => new Date(Date.parse(monday + 'T00:00:00-04:00') + offset);
export const isWeekly = (id: string) => /^weekly-\d{4}-\d{2}-\d{2}$/.test(id);

export function weeklySlot(instant: number, offset: number) {
  const monday = weekOf(instant);
  return { id: 'weekly-' + monday, at: plannedAt(monday, offset) };
}

// A worker can publish after midnight or after a delayed poll. The key names
// the original local week, independently of the actual start of the search.
export function weeklyTime(id: string, offset: number | null) {
  return offset !== null && isWeekly(id) ? plannedAt(id.slice('weekly-'.length), offset) : null;
}

function dueId(now: Date, offset: number) {
  const slot = weeklySlot(+now, offset);
  return now >= slot.at ? slot.id : null;
}

export async function enqueueWeeklyRound(jobs: Jobs, clock: Clock, schedule: ReturnType<typeof parseWeeklySchedule>,
  prepare: Prepare): Promise<boolean> {
  if (schedule === null) return false;
  const id = dueId(clock(), schedule);
  if (!id) return false;
  return jobs.transaction(async db => {
    const now = await reserveRound(db, clock, null);
    // A manual round may have held the lock across a week boundary.
    if (!now || dueId(now, schedule) !== id) return false;
    const { service, seconds } = policies[kind];
    // The job outlives its local week even after failure. A restart cannot trigger it twice.
    const added = await db.$executeRaw`INSERT INTO grupo2.jobs
      (id,service,owner,kind,status,completed,created,updated,expires,deadline)
      VALUES(${id},${service},${owner},${kind},'queued',0,${now},${now},${new Date(+now + week)},${new Date(+now + seconds * 1000)})
      ON CONFLICT (id) DO NOTHING`;
    if (!added) return false;
    await prepare(db, id, null);
    return true;
  });
}
