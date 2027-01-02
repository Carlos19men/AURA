import type { Prisma } from '@prisma/client';
import type { AcademicEventType } from '../../academic-event.constants.js';
import {
  createAcademicEventId,
  resolveEventCorrelationId,
} from '../../domain/academic-event.policy.js';

/** Academic change recorded for later publication. */
export interface RecordAcademicEventInput {
  eventType: AcademicEventType;
  resourceId: string;
  resourceVersion: number;
  correlationId: string;
  ownerExternalId: string | null;
  operationId: string | null;
  occurredAt: Date;
}

/**
 * Stores the event in the caller's transaction, so a change and its event are
 * committed together and a rolled-back change never announces anything.
 */
export async function recordAcademicEvent(
  tx: Prisma.TransactionClient,
  input: RecordAcademicEventInput,
): Promise<void> {
  await tx.academicEventOutbox.create({
    data: {
      ...input,
      eventId: createAcademicEventId(),
      correlationId: resolveEventCorrelationId(input.correlationId),
    },
  });
}
