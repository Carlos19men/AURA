import { unavailable } from '../../operations/database.js';
import { ProblemException } from '../../shared/problem.js';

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

/** The provider answered and made no change. After any other failure of `create` the event may exist. */
export class Refused extends ProblemException {}

/** One attempt of the worker. */
export interface Turn {
  signal: AbortSignal;
  /** Throws when the change is no longer allowed. An adapter calls it right before every change it makes. */
  check: () => Promise<void>;
}

/** Calendar events of the sessions, named by `eventId`. An adapter never receives subjects or topics. */
export interface Meetings {
  /** Rejects when the event exists but no longer matches the session. */
  find: (meeting: Meeting, turn: Turn) => Promise<MeetingEvent | null>;
  /** Rejects with `Refused` when the event certainly was not created. */
  create: (meeting: Meeting, turn: Turn) => Promise<MeetingEvent>;
  /** `missing` when a calendar that does answer has no such event, because creation may have stopped halfway or still be on its way. */
  remove: (eventId: string, signal: AbortSignal) => Promise<'removed' | 'missing'>;
}

export const MEETINGS = Symbol('MEETINGS');

/** Integrated mode until someone organizes the events (D04). */
export const noMeetings: Meetings = { find: async () => unavailable(), create: async () => unavailable(), remove: async () => unavailable() };

/** Local double. The domain is reserved, so a link never opens. */
export const localMeetings: Meetings = {
  find: () => Promise.resolve(null),
  create: async ({ sessionId, modality }, { check }) => {
    await check();
    return { link: modality === 'online' ? 'https://meet.example.invalid/' + sessionId : null };
  },
  remove: () => Promise.resolve('removed'),
};
