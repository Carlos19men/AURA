import type { AcademicEventEnvelope } from '../../domain/academic-event.types.js';

/** Injection token for the optional physical transport of academic events. */
export const ACADEMIC_EVENT_TRANSPORT_PORT = Symbol(
  'ACADEMIC_EVENT_TRANSPORT_PORT',
);

/** Broker adapter; replaceable until the platform approves broker and bindings. */
export interface AcademicEventTransportPort {
  /** Resolves only after the broker accepts the message. */
  publish(envelope: AcademicEventEnvelope): Promise<void>;
}
