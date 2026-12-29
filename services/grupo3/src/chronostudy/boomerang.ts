import { Fault } from '../shared/http.js';
import { timedRead } from '../shared/provider-read.js';
import { freeWindows, intersect, type Interval } from './availability.js';
import type { Schedule } from './planner.js';

// Only intervals and the fingerprint of the authorized preview can cross into planning.
export type Tutoring = {
  stamp?: string;
  windows: Interval[];
  sessions: {
    state: 'proposed' | 'confirmed' | 'scheduled' | 'completed' | 'cancelled';
    interval: Interval;
  }[];
};
// AURA supplies a reader scoped to this student.
export type ReadTutoring = (
  ownerId: string,
  scope: 'boomerang:read',
  range: { from: string; to: string },
  signal: AbortSignal,
) => Promise<Tutoring | null>;
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' });

export async function previewTutoring(
  ownerId: string,
  input: Pick<Schedule, 'windows' | 'busy' | 'minimumMinutes'>,
  read: ReadTutoring,
  now = Date.now(),
  revoked?: AbortSignal,
  approvedStamp?: string,
) {
  const { windows, busy, minimumMinutes } = input;
  if (!ownerId.trim()) throw new Fault(403, 'TUTORING_ACCESS_DENIED');
  freeWindows(windows, busy, minimumMinutes, now);
  const start = Math.min(...windows.map((w) => Date.parse(w.start)));
  const end = Math.max(...windows.map((w) => Date.parse(w.end)));
  if (!windows.length || day.format(start) < day.format(now) || end - start > 14 * 86400_000)
    throw new Fault(422, 'INVALID_TUTORING_RANGE');
  let result;
  try {
    const range = { from: new Date(start).toISOString(), to: new Date(end).toISOString() };
    result = await timedRead(
      (signal) => read(ownerId, 'boomerang:read', range, signal),
      revoked,
      5000,
      () => new Fault(503, 'MANUAL_ENTRY_AVAILABLE'),
    );
  } catch (error) {
    if (revoked?.aborted) throw new Fault(403, 'TUTORING_ACCESS_DENIED');
    if (error instanceof Fault && [401, 403, 429].includes(error.status)) throw error;
    throw new Fault(503, 'MANUAL_ENTRY_AVAILABLE');
  }
  if (!result) throw new Fault(403, 'TUTORING_ACCESS_DENIED');
  if (approvedStamp !== undefined && (!approvedStamp || approvedStamp !== result.stamp))
    throw new Fault(409, 'RECONFIRM_TUTORING');
  try {
    const confirmed = result.sessions.flatMap(({ state, interval }) => {
      if (state === 'confirmed' || state === 'scheduled') return [interval];
      if (['proposed', 'completed', 'cancelled'].includes(state)) return [];
      throw new RangeError('Unknown tutoring state');
    });
    // Only the occupied portions of the selected windows may enter an explicitly confirmed schedule.
    const occupied = intersect(windows, [...busy, ...confirmed]);
    if (occupied.length > 1000) throw new Fault(422, 'TOO_MANY_COMMITMENTS');
    const study = freeWindows(windows, occupied, minimumMinutes, now);
    // Calendar availability is filtered by campus hours. It cannot define all study time.
    const suggestions = freeWindows(intersect(study, result.windows), [], minimumMinutes, now);
    return { busy: occupied, study, suggestions, ...(result.stamp ? { stamp: result.stamp } : {}) };
  } catch (error) {
    if (error instanceof Fault) throw error;
    throw new Fault(503, 'INVALID_PROVIDER_RESPONSE');
  }
}
