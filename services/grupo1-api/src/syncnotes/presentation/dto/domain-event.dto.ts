import { ApiProperty } from '@nestjs/swagger';
import {
  SYNCNOTES_EVENT_PRODUCER,
  SYNCNOTES_EVENT_SCHEMA_VERSION,
  SYNCNOTES_MATERIAL_EVENT_TYPES,
  type SyncnotesMaterialEventType,
} from '../../domain/domain-events.types.js';
import {
  SyncnotesFieldBounds,
  SyncnotesSwaggerExample,
} from '../../syncnotes.constants.js';

/** Safe reference payload included inside SyncNotes domain events. */
export class SyncnotesMaterialEventDataDto {
  @ApiProperty({
    nullable: true,
    type: String,
    example: SyncnotesSwaggerExample.OWNER_ID,
    description:
      'Safe reference to the material owner (UUID or external ID). Never ' +
      'includes credentials, tokens, or member lists.',
  })
  ownerId!: string | null;

  @ApiProperty({
    nullable: true,
    type: String,
    example: SyncnotesSwaggerExample.EVENT_OPERATION_ID,
    description:
      'Safe reference to the associated asynchronous operation when ' +
      'applicable; null for synchronous transitions such as logical retirement.',
  })
  operationId!: string | null;
}

/** AsyncAPI 3.0.0 envelope describing a SyncNotes material domain event. */
export class SyncnotesDomainEventEnvelopeDto {
  @ApiProperty({
    example: SyncnotesSwaggerExample.EVENT_ID,
    description:
      'Unique deterministic domain event identifier for consumer deduplication.',
  })
  eventId!: string;

  @ApiProperty({
    enum: SYNCNOTES_MATERIAL_EVENT_TYPES,
    example: SYNCNOTES_MATERIAL_EVENT_TYPES[0],
    description:
      'Logical event name defined by the Group 1 AsyncAPI 3.0.0 contract.',
  })
  type!: SyncnotesMaterialEventType;

  @ApiProperty({
    example: SYNCNOTES_EVENT_PRODUCER,
    description: 'Producer service declared in the AsyncAPI contract.',
  })
  producer!: typeof SYNCNOTES_EVENT_PRODUCER;

  @ApiProperty({
    format: 'date-time',
    example: SyncnotesSwaggerExample.EVENT_OCCURRED_AT,
    description: 'UTC ISO-8601 timestamp when the domain transition occurred.',
  })
  occurredAt!: string;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    example: SYNCNOTES_EVENT_SCHEMA_VERSION,
    description: 'Integer version of the logical event envelope schema.',
  })
  schemaVersion!: typeof SYNCNOTES_EVENT_SCHEMA_VERSION;

  @ApiProperty({
    example: SyncnotesSwaggerExample.MATERIAL_ID,
    description: 'Identifier of the affected study material (materialId).',
  })
  resourceId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    example: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    description:
      'Positive integer version of the material resource associated with the ' +
      'published transition.',
  })
  resourceVersion!: number;

  @ApiProperty({
    example: SyncnotesSwaggerExample.CORRELATION_ID,
    description:
      'Correlation identifier propagated from the originating request ' +
      '(X-Correlation-Id / X-Request-Id).',
  })
  correlationId!: string;

  @ApiProperty({
    type: () => SyncnotesMaterialEventDataDto,
    description:
      'Safe payload aligned with AsyncAPI 3.0.0 (only safe references, no ' +
      'document bytes, private text, tokens, or credentials).',
  })
  data!: SyncnotesMaterialEventDataDto;
}
