import { Fault } from '../shared/http.js';
import { freeWindows, iso, type Interval } from './availability.js';
import type { Schedule } from './planner.js';

// Local projection for testing A-04. G2 has not published a machine-readable availability schema.
export type Tutoring = {
  windows: Interval[];
  sessions: {
    state: 'proposed' | 'confirmed' | 'scheduled' | 'completed' | 'cancelled';
    interval: Interval;
  }[];
};
// The simulated platform checks delegated access and returns only this student's intervals.
type Read = (
  ownerId: string,
  scope: 'boomerang:read',
  range: { from: string; to: string },
) => Promise<Tutoring | null>;
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' });

export async function previewTutoring(
  ownerId: string,
  input: Pick<Schedule, 'windows' | 'busy' | 'minimumMinutes'>,
  read: Read,
  now = Date.now(),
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
    result = await read(ownerId, 'boomerang:read', {
      from: new Date(start).toISOString(),
      to: new Date(end).toISOString(),
    });
  } catch (error) {
    if (error instanceof Fault && [401, 403, 429].includes(error.status)) throw error;
    throw new Fault(503, 'MANUAL_ENTRY_AVAILABLE');
  }
  if (!result) throw new Fault(403, 'TUTORING_ACCESS_DENIED');
  const confirmed = result.sessions
    .filter((s) => s.state === 'confirmed' || s.state === 'scheduled')
    .map((s) => s.interval);
  const study = freeWindows(windows, [...busy, ...confirmed], minimumMinutes, now);
  // Calendar free/busy is filtered by campus hours and tutoring duration. It cannot define all study time.
  const offered = freeWindows(result.windows, [], minimumMinutes, now);
  const shared = study.flatMap((a) =>
    offered.flatMap((b) => {
      const start = Math.max(Date.parse(a.start), Date.parse(b.start));
      const end = Math.min(Date.parse(a.end), Date.parse(b.end));
      return start < end ? [iso({ start, end })] : [];
    }),
  );
  return { study, suggestions: freeWindows(shared, [], minimumMinutes, now) };
}
