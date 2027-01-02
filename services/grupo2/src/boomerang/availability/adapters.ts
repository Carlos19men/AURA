import { unavailable } from '../../operations/database.js';
import type { Clock } from '../../shared/clock.js';
import type { AppConfig } from '../../shared/config.js';
import type { Profiles } from '../profiles/profiles.js';
import { type AvailabilityPorts, AvailabilityReader } from './reader.js';
import type { Interval, Range } from './windows.js';

// Synthetic fixtures for present and future dates in Caracas (UTC-04:00).
// Only called after the reader has checked the date range and the owner's permission.
function daily({ from, to }: Range, start: string, end: string): Interval[] {
  const first = Date.parse(from) - 4 * 3600_000;
  const last = Date.parse(to) - 4 * 3600_000;
  const day = 86_400_000;
  const intervals: Interval[] = [];
  for (let ms = Math.floor(first / day) * day; ms < last; ms += day) {
    const date = new Date(ms).toISOString().slice(0, 10);
    intervals.push({ startAt: date + 'T' + start + ':00-04:00', endAt: date + 'T' + end + ':00-04:00' });
  }
  return intervals;
}

/** Busy hours of one student's calendar. */
export type ReadFreeBusy = AvailabilityPorts['freeBusy'];
export const FREE_BUSY = Symbol('FREE_BUSY');

/** Integrated mode until someone holds the students' authorizations (D04). Then it is `GoogleFreeBusy`. */
export const freeBusyReader = (config: AppConfig, clock: Clock): ReadFreeBusy => (_subject, range) => {
  if (config.mode !== 'local') return unavailable();
  return Promise.resolve({ busy: daily(range, '09:00', '10:15'), readAt: clock().toISOString() });
};

export function availabilityReader(config: AppConfig, profiles: Profiles, clock: Clock, freeBusy: ReadFreeBusy) {
  return new AvailabilityReader({
    clock,
    profile: (subject, signal) => profiles.forAvailability(subject, signal),
    hours: (range) => {
      if (config.mode !== 'local') return unavailable();
      return Promise.resolve({
        campuses: new Map([
          ['campus-example-01', daily(range, '08:00', '11:00')],
          ['campus-example-02', daily(range, '13:00', '17:00')],
        ]),
        online: daily(range, '08:00', '18:00'),
      });
    },
    freeBusy,
  });
}
