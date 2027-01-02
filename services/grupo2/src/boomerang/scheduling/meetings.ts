import { unavailable } from '../../operations/database.js';

export interface Meeting {
  sessionId: string;
  eventId: string;
  startAt: Date;
  endAt: Date;
  modality: 'online' | 'in_person';
  campusId: string | null;
  /** Owners of the two profiles. Only the adapter turns them into addresses. */
  attendees: string[];
}

/** An online session is not ready until its link exists. */
export interface MeetingEvent { link: string | null }

/** Calendar events of the sessions, named by `eventId`. An adapter never receives subjects or topics. */
export interface Meetings {
  find: (meeting: Meeting, signal: AbortSignal) => Promise<MeetingEvent | null>;
  create: (meeting: Meeting, signal: AbortSignal) => Promise<MeetingEvent>;
  /** `missing` when a calendar that does answer has no such event, because creation may have stopped halfway. */
  remove: (eventId: string, signal: AbortSignal) => Promise<'removed' | 'missing'>;
}

export const MEETINGS = Symbol('MEETINGS');

/** Integrated mode until someone organizes the events (D04). */
export const noMeetings: Meetings = { find: async () => unavailable(), create: async () => unavailable(), remove: async () => unavailable() };

/** Local double. The domain is reserved, so a link never opens. */
export const localMeetings: Meetings = {
  find: () => Promise.resolve(null),
  create: ({ sessionId, modality }) => Promise.resolve({ link: modality === 'online' ? 'https://meet.example.invalid/' + sessionId : null }),
  remove: () => Promise.resolve('removed'),
};
