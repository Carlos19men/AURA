import type { Clock } from '../shared/clock.js';

export interface CalendarConnection {
  state: 'connected' | 'not_connected' | 'revoked' | 'error';
  scope: 'freebusy_readonly' | null;
  checkedAt: string | null;
}

/** Reports the last known state of the Google authorization. It never reads events. */
export interface CalendarConnections {
  of(owner: string): Promise<CalendarConnection>;
  // Local authorization snapshot only. A round never calls Google inside admission.
  roundSubjects?(): string[];
}

export const CALENDAR_CONNECTIONS = Symbol('CALENDAR_CONNECTIONS');

/** Integrated mode until someone holds the Google authorizations (D04): nobody is connected. */
export const noCalendarConnections: CalendarConnections = {
  of: () => Promise.resolve({ state: 'not_connected', scope: null, checkedAt: null }),
};

/** Local double. Only student-a starts connected. */
export class LocalCalendarConnections implements CalendarConnections {
  private readonly states = new Map<string, CalendarConnection['state']>([['student-a', 'connected']]);

  constructor(private readonly clock: Clock) {}

  set(owner: string, state: CalendarConnection['state']) {
    this.states.set(owner, state);
  }

  roundSubjects() {
    return [...this.states].filter(([, state]) => state === 'connected' || state === 'error').map(([owner]) => owner);
  }

  of(owner: string): Promise<CalendarConnection> {
    const state = this.states.get(owner) ?? 'not_connected';
    return Promise.resolve({ state, scope: state === 'connected' ? 'freebusy_readonly' : null, checkedAt: this.states.has(owner) ? this.clock().toISOString() : null });
  }
}
