import { unavailable } from '../../operations/database.js';

export interface Meeting {
  sessionId: string;
  startAt: Date;
  endAt: Date;
  modality: 'online' | 'in_person';
  campusId: string | null;
}

/**
 * Calendar events of the sessions. A real adapter names each event after its session, so that repeating a call
 * changes nothing, and stops when the signal aborts. It never receives subjects or topics.
 */
export interface Meetings {
  /** Returns the link of every online session. */
  create: (meetings: Meeting[], signal: AbortSignal) => Promise<Map<string, string>>;
  /** Succeeds when an event does not exist, because creation may have stopped halfway. */
  remove: (sessionIds: string[], signal: AbortSignal) => Promise<void>;
}

export const MEETINGS = Symbol('MEETINGS');

/** Integrated mode until someone organizes the events (D04). */
export const noMeetings: Meetings = { create: async () => unavailable(), remove: async () => unavailable() };

/** Local double. The domain is reserved, so a link never opens. */
export const localMeetings: Meetings = {
  create: meetings => Promise.resolve(new Map(meetings.filter(m => m.modality === 'online')
    .map(m => [m.sessionId, 'https://meet.example.invalid/' + m.sessionId]))),
  remove: () => Promise.resolve(),
};
