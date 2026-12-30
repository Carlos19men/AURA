import type { Clock } from '../../shared/clock.js';
import { ProblemException } from '../../shared/problem.js';
import { calculateAvailability, validateRange, type FreeBusy, type Interval, type Range } from './windows.js';

// Narrow projections only: identity comes from the verified caller, never the query.
interface Profile {
  calendar: {
    state: 'connected' | 'not_connected' | 'revoked' | 'error';
    scope: 'freebusy_readonly' | null;
  };
  preferences: {
    modalities: readonly ('in_person' | 'online')[];
    campusIds: readonly string[];
    sessionMinutes: 45 | 60;
  };
}

export interface AvailabilityPorts {
  clock: Clock;
  profile(subject: string, signal: AbortSignal): Promise<Profile | null>;
  hours(range: Range, signal: AbortSignal): Promise<{
    online?: readonly Interval[];
    campuses: ReadonlyMap<string, readonly Interval[]>;
  }>;
  freeBusy(subject: string, range: Range, signal: AbortSignal): Promise<FreeBusy>;
}

const minute = 60_000;
const deadline = 5_000;

export class AvailabilityReader {
  // Per-process sliding quota. Only the verified identity and timestamps are retained.
  private readonly queries = new Map<string, number[]>();
  private nextSweep = 0;

  constructor(private readonly ports: AvailabilityPorts) {}

  private consume(subject: string, now: number) {
    if (now >= this.nextSweep) {
      for (const [id, times] of this.queries) {
        if (times.at(-1)! <= now - minute) this.queries.delete(id);
      }
      this.nextSweep = now + minute;
    }
    const times = (this.queries.get(subject) ?? []).filter(at => at > now - minute);
    if (times.length >= 10) {
      throw new ProblemException('RATE_LIMITED', { retryAfterSeconds: Math.ceil((times[0]! + minute - now) / 1000) });
    }
    this.queries.set(subject, [...times, now]);
  }

  async read(subject: string, range: Range) {
    return (await this.loadWindows(subject, range)).publicResult;
  }

  // Internal round reads must not consume the student's interactive quota.
  // Preserve the opening hours of each venue, even when online hours cover them.
  async forRound(subject: string, range: Range, reservations: readonly Interval[]) {
    return (await this.loadWindows(subject, range, reservations)).venues;
  }

  private async loadWindows(subject: string, { from, to }: Range, reservations?: readonly Interval[]) {
    const now = this.ports.clock();
    const span = validateRange({ from, to }, now);
    if (!reservations) this.consume(subject, now.getTime());
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      const profile = await this.ports.profile(subject, signal);
      signal.throwIfAborted();
      if (!profile) throw new ProblemException('RESOURCE_NOT_FOUND');
      const { calendar, preferences } = profile;
      if (calendar.state === 'error') throw new ProblemException('DEPENDENCY_UNAVAILABLE');
      if (calendar.state !== 'connected' || calendar.scope !== 'freebusy_readonly') {
        throw new ProblemException('EXTERNAL_AUTHORIZATION_REQUIRED');
      }
      const { sessionMinutes, modalities, campusIds } = preferences;
      if (![45, 60].includes(sessionMinutes) || !modalities.length ||
          (modalities.includes('in_person') && !campusIds.length)) throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');

      // Online hours must be explicitly configured too. [] means closed, absence means unknown.
      const hours = await this.ports.hours({ from, to }, signal);
      signal.throwIfAborted();
      const venues = new Map<string | null, Interval[]>();
      const keys: (string | null)[] = modalities.includes('in_person') ? [...campusIds] : [];
      if (modalities.includes('online')) keys.push(null);
      const confirmed = keys.map(id => {
        const items = id === null ? hours.online : hours.campuses.get(id);
        if (!items) throw new ProblemException('DEPENDENCY_UNAVAILABLE');
        return items;
      });
      const reading = await this.ports.freeBusy(subject, { from, to }, signal);
      signal.throwIfAborted();
      if (reservations) {
        const combined = { ...reading, busy: [...reading.busy, ...reservations] };
        for (const [i, id] of keys.entries()) {
          venues.set(id, calculateAvailability(span, sessionMinutes, [confirmed[i]!], combined).windows);
        }
      }
      return { venues, publicResult: calculateAvailability(span, sessionMinutes, confirmed, reading) };
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new ProblemException('PROCESSING_DEADLINE_EXCEEDED'));
      }, deadline);
    });
    try {
      return await Promise.race([load(), timeout]);
    } catch (error) {
      if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
        throw new ProblemException('PROCESSING_DEADLINE_EXCEEDED');
      }
      if (error instanceof ProblemException) throw error;
      throw new ProblemException('DEPENDENCY_UNAVAILABLE');
    } finally {
      clearTimeout(timer);
    }
  }
}
