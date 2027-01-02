import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Meeting, MeetingEvent, Meetings } from '../scheduling/meetings.js';
import { type Access, authorized, call, record, unavailable, untilAbort } from './google.js';

const scope = 'https://www.googleapis.com/auth/calendar.events.owned';
const timeZone = 'America/Caracas';
// Google prepares the link after answering. What is left waits for the worker's next attempt.
const linkPausesMs = [500, 1000, 2000];

/** The dedicated account that owns the events. It is never a student's. */
type Organizer = (signal: AbortSignal) => Promise<(Access & { calendarId: string }) | null>;
/** Institutional address of one member, known only to the platform. */
type Address = (owner: string, signal: AbortSignal) => Promise<string | null>;

const conference = () => ({ conferenceData: { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } } });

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
  constructor(private readonly organizer: Organizer, private readonly address: Address) {}

  async find(meeting: Meeting, signal: AbortSignal): Promise<MeetingEvent | null> {
    const access = await this.access(signal);
    const { status, body } = await call(access, { method: 'GET', path: this.path(access, meeting.eventId) }, signal);
    if (status === 404) return null;
    // Google keeps deleted events, and their identifier cannot be used again.
    if (status !== 200 || record(body).status === 'cancelled') throw unavailable();
    return this.ready(access, meeting, body, signal);
  }

  async create(meeting: Meeting, signal: AbortSignal): Promise<MeetingEvent> {
    const access = await this.access(signal);
    const attendees = await Promise.all(meeting.attendees.map(async owner => {
      const email = await untilAbort(signal, () => this.address(owner, signal)).catch(() => null);
      if (!email || !/^[^\s@]+@[^\s@]+$/.test(email)) throw unavailable();
      return { email };
    }));
    const online = meeting.modality === 'online';
    const { status, body } = await call(access, {
      method: 'POST', path: this.path(access), query: { conferenceDataVersion: '1', sendUpdates: 'all' }, repeatable: false,
      body: {
        id: meeting.eventId, summary: 'Tutoría de Boomerang', visibility: 'private', guestsCanInviteOthers: false, attendees,
        start: { dateTime: meeting.startAt.toISOString(), timeZone }, end: { dateTime: meeting.endAt.toISOString(), timeZone },
        ...(online ? conference() : { location: meeting.campusId, description: 'La sede no implica una reserva de aula.' }),
      },
    }, signal);
    if (status === 409) {
      const event = await this.find(meeting, signal);
      if (event) return event;
    }
    if (status !== 200) throw unavailable();
    return this.ready(access, meeting, body, signal);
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

  private async access(signal: AbortSignal) {
    return authorized(await untilAbort(signal, () => this.organizer(signal)).catch(() => { throw unavailable(); }), scope);
  }

  private path({ calendarId }: { calendarId: string }, eventId?: string) {
    return `/calendars/${encodeURIComponent(calendarId)}/events` + (eventId ? '/' + encodeURIComponent(eventId) : '');
  }

  /** The event exists from here on, so a link that is still missing is not an error. */
  private async ready(access: Access & { calendarId: string }, { modality, eventId }: Meeting, event: unknown, signal: AbortSignal) {
    if (modality === 'in_person') return { link: null };
    let current = meet(event);
    const path = this.path(access, eventId);
    try {
      for (const pause of linkPausesMs) {
        if (current.link) break;
        if (current.status !== 'pending') {
          // Google ignores a repeated request, so each one has its own identifier.
          const { status, body } = await call(access, { method: 'PATCH', path, query: { conferenceDataVersion: '1' }, body: conference() }, signal);
          if (status !== 200) break;
          current = meet(body);
          if (current.link) break;
        }
        await sleep(pause, undefined, { signal });
        const { status, body } = await call(access, { method: 'GET', path }, signal);
        if (status !== 200) break;
        current = meet(body);
      }
    } catch {
      // The next attempt finds the event and asks for the link again.
    }
    return { link: current.link };
  }
}
