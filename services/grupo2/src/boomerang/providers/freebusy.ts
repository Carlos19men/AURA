import type { Clock } from '../../shared/clock.js';
import type { FreeBusy, Range } from '../availability/windows.js';
import { type Access, authorized, call, record, unavailable, untilAbort } from './google.js';

const scope = 'https://www.googleapis.com/auth/calendar.freebusy';

/** The platform resolves the student's own authorization. It must never return someone else's. */
type Resolve = (owner: string, signal: AbortSignal) => Promise<(Access & { owner: string }) | null>;

/** Busy hours of the student's main calendar. The permission cannot read titles, places or guests. */
export class GoogleFreeBusy {
  constructor(private readonly resolve: Resolve, private readonly clock: Clock) {}

  async read(owner: string, { from, to }: Range, signal: AbortSignal): Promise<FreeBusy> {
    const found = await untilAbort(signal, () => this.resolve(owner, signal)).catch(() => { throw unavailable(); });
    const access = authorized(found?.owner === owner ? found : null, scope);
    const { status, body } = await call(access, {
      method: 'POST', path: '/freeBusy',
      body: { timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), items: [{ id: 'primary' }] },
    }, signal);
    if (status !== 200) throw unavailable();
    const { busy, errors } = record(record(record(body).calendars).primary);
    // A calendar that could not be read must never look free.
    if (!Array.isArray(busy) || (errors !== undefined && (!Array.isArray(errors) || errors.length))) throw unavailable();
    return {
      readAt: this.clock().toISOString(),
      busy: busy.map(item => {
        const { start, end } = record(item);
        if (typeof start !== 'string' || typeof end !== 'string') throw unavailable();
        return { startAt: start, endAt: end };
      }),
    };
  }
}
