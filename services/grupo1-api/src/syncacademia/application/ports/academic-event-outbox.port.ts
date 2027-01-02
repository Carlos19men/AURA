import type { AcademicEventFailureCode } from '../../academic-event.constants.js';
import type { AcademicEventRecord } from '../../domain/academic-event.types.js';

/** Injection token for the persisted academic event outbox. */
export const ACADEMIC_EVENT_OUTBOX_PORT = Symbol('ACADEMIC_EVENT_OUTBOX_PORT');

/** Event pending delivery together with its delivery bookkeeping. */
export interface PendingAcademicEvent extends AcademicEventRecord {
  id: string;
  attempts: number;
}

/** Input used to reserve one event for a single dispatcher instance. */
export interface ClaimAcademicEventInput {
  id: string;
  attempts: number;
  leaseUntil: Date;
}

/** Input used to record a failed delivery that can be retried. */
export interface ScheduleEventRetryInput {
  id: string;
  nextAttemptAt: Date;
  failureCode: AcademicEventFailureCode;
}

/** Persistence contract used by the dispatcher to deliver committed events. */
export interface AcademicEventOutboxPort {
  findDueEvents(now: Date, limit: number): Promise<PendingAcademicEvent[]>;
  /** Returns false when another instance already took the event. */
  claimEvent(input: ClaimAcademicEventInput): Promise<boolean>;
  markPublished(id: string, publishedAt: Date): Promise<void>;
  scheduleRetry(input: ScheduleEventRetryInput): Promise<void>;
  markFailed(id: string, failureCode: AcademicEventFailureCode): Promise<void>;
  /** Fails pending events created before the limit and returns how many. */
  expirePendingEvents(createdBefore: Date): Promise<number>;
  deleteEventsCreatedBefore(createdBefore: Date): Promise<number>;
}
