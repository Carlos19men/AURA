import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { ProblemException } from '../../shared/problem.js';
import { type Meeting, type MeetingEvent, type Meetings, Refused, type Turn } from '../scheduling/meetings.js';
import { type Access, authorized, call, record, unavailable, untilAbort } from './google.js';

const scope = 'https://www.googleapis.com/auth/calendar.events.owned';
const timeZone = 'America/Caracas';
// Google prepares the link after answering. What is left waits for the worker's next attempt.
const defaultPausesMs = [500, 1000, 2000];

/** The dedicated account that owns the events. It is never a student's. */
type Organizer = (signal: AbortSignal) => Promise<(Access & { calendarId: string }) | null>;
/** Institutional address of one member, known only to the platform. */
type Address = (owner: string, signal: AbortSignal) => Promise<string | null>;

const conference = () => ({ conferenceData: { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } } });

const instant = (time: unknown) => Date.parse(String(record(time).dateTime));

/** Whether the event is still the session that the members accepted. Someone may have changed it in Google. */
function matches(body: unknown, { startAt, endAt }: Meeting, addresses: string[]) {
  const { status, start, end, attendees } = record(body);
  const invited = (Array.isArray(attendees) ? attendees : []).map(record).filter(a => a.organizer !== true).map(a => String(a.email).toLowerCase());
  return status !== 'cancelled' && instant(start) === +startAt && instant(end) === +endAt
    && invited.sort().join() === addresses.map(a => a.toLowerCase()).sort().join();
}

/** The link once it exists, and how its creation is going. */
function meet(body: unknown) {
  const { conferenceData } = record(body);
  if (conferenceData === undefined) return { link: null, status: 'missing' };
  const { entryPoints, createRequest } = record(conferenceData);
  const video = Array.isArray(entryPoints) ? entryPoints.map(record).find(e => e.entryPointType === 'video')?.uri : undefined;
  if (typeof video === 'string' && video.startsWith('https://')) return { link: video, status: 'success' };
  const status = createRequest === undefined ? 'missing' : record(record(createRequest).status).statusCode;
  return { link: null, status };
}

/** Events of the sessions in the organizer's calendar. Google sends the invitations and the cancellations. */
export class GoogleMeetings implements Meetings {
  constructor(private readonly organizer: Organizer, private readonly address: Address, private readonly linkPausesMs = defaultPausesMs) {}

  async find(meeting: Meeting, turn: Turn): Promise<MeetingEvent | null> {
    const { signal } = turn;
    const access = await this.access(signal);
    const { status, body } = await call(access, { method: 'GET', path: this.path(access, meeting.eventId) }, signal);
    if (status === 404) return null;
    // Google keeps deleted events, and their identifier cannot be used again.
    if (status !== 200 || record(body).status === 'cancelled') throw unavailable();
    const addresses = await this.addresses(meeting, signal);
    if (!matches(body, meeting, addresses)) throw new ProblemException('STATE_CONFLICT');
    return this.ready(access, meeting, addresses, body, turn);
  }

  async create(meeting: Meeting, turn: Turn): Promise<MeetingEvent> {
    const { signal } = turn;
    const access = await this.access(signal);
    const addresses = await this.addresses(meeting, signal);
    await turn.check();
    const online = meeting.modality === 'online';
    const { status, body } = await call(access, {
      method: 'POST', path: this.path(access), query: { conferenceDataVersion: '1', sendUpdates: 'all' }, repeatable: false,
      body: {
        id: meeting.eventId, summary: 'Tutoría de Boomerang', visibility: 'private', guestsCanInviteOthers: false, attendees: addresses.map(email => ({ email })),
        start: { dateTime: meeting.startAt.toISOString(), timeZone }, end: { dateTime: meeting.endAt.toISOString(), timeZone },
        ...(online ? conference() : { location: meeting.campusId, description: 'La sede no implica una reserva de aula.' }),
      },
    }, signal);
    if (status === 409) {
      // The event exists, so a refusal of this search says nothing about it.
      const event = await this.find(meeting, turn).catch((error: unknown) => { throw error instanceof Refused ? unavailable() : error; });
      if (event) return event;
    }
    if (status !== 200) throw unavailable();
    return this.ready(access, meeting, addresses, body, turn);
  }

  async remove(eventId: string, signal: AbortSignal) {
    const access = await this.access(signal);
    const { status } = await call(access, { method: 'DELETE', path: this.path(access, eventId), query: { sendUpdates: 'all' } }, signal);
    if ([200, 204, 410].includes(status)) return 'removed';
    if (status !== 404) throw unavailable();
    // Google gives the same answer when the whole calendar is out of reach.
    const calendar = await call(access, { method: 'GET', path: this.path(access), query: { maxResults: '1', fields: 'kind' } }, signal);
    if (calendar.status !== 200) throw unavailable();
    return 'missing';
  }

  private addresses({ attendees }: Meeting, signal: AbortSignal) {
    return Promise.all(attendees.map(async owner => {
      const email = await untilAbort(signal, () => this.address(owner, signal)).catch(() => null);
      if (!email || !/^[^\s@]+@[^\s@]+$/.test(email)) throw unavailable();
      return email;
    }));
  }

  private async access(signal: AbortSignal) {
    return authorized(await untilAbort(signal, () => this.organizer(signal)).catch(() => { throw unavailable(); }), scope);
  }

  private path({ calendarId }: { calendarId: string }, eventId?: string) {
    return `/calendars/${encodeURIComponent(calendarId)}/events` + (eventId ? '/' + encodeURIComponent(eventId) : '');
  }

  /** The event exists from here on, so a link that is still missing is not an error. */
  private async ready(access: Access & { calendarId: string }, meeting: Meeting, addresses: string[], event: unknown, { signal, check }: Turn) {
    if (meeting.modality === 'in_person') return { link: null };
    let current = meet(event);
    const path = this.path(access, meeting.eventId);
    try {
      for (const pause of this.linkPausesMs) {
        if (current.link) break;
        if (current.status !== 'pending') {
          // Google ignores a repeated request, so each one has its own identifier.
          await check();
          const { status, body } = await call(access, { method: 'PATCH', path, query: { conferenceDataVersion: '1' }, body: conference(), repeatable: false }, signal);
          if (status !== 200 || !matches(body, meeting, addresses)) break;
          current = meet(body);
          if (current.link) break;
        }
        await sleep(pause, undefined, { signal });
        const { status, body } = await call(access, { method: 'GET', path }, signal);
        // A cancelled event can keep its link.
        if (status !== 200 || !matches(body, meeting, addresses)) break;
        current = meet(body);
      }
    } catch {
      // The next attempt finds the event and asks for the link again.
    }
    return { link: current.link };
  }
}
