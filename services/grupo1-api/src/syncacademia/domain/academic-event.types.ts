import type {
  ACADEMIC_EVENT_PRODUCER,
  ACADEMIC_EVENT_SCHEMA_VERSION,
  AcademicEventType,
} from '../academic-event.constants.js';

/** Persisted change that must be announced to authorized consumers. */
export interface AcademicEventRecord {
  eventId: string;
  eventType: string;
  resourceId: string;
  resourceVersion: number;
  correlationId: string;
  ownerExternalId: string | null;
  operationId: string | null;
  occurredAt: Date;
}

/** Message envelope declared by the AsyncAPI contract; it only holds references. */
export interface AcademicEventEnvelope {
  readonly eventId: string;
  readonly type: AcademicEventType;
  readonly producer: typeof ACADEMIC_EVENT_PRODUCER;
  readonly occurredAt: string;
  readonly schemaVersion: typeof ACADEMIC_EVENT_SCHEMA_VERSION;
  readonly resourceId: string;
  readonly resourceVersion: number;
  readonly correlationId: string;
  readonly data: {
    readonly ownerId: string | null;
    readonly operationId: string | null;
  };
}
