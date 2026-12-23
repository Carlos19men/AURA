import { ApiProperty } from '@nestjs/swagger';
import {
  SYNCNOTES_EVENT_PRODUCER,
  SYNCNOTES_EVENT_SCHEMA_VERSION,
  SYNCNOTES_MATERIAL_EVENT_TYPES,
  type SyncnotesMaterialEventType,
} from '../../domain/domain-events.types.js';

export class SyncnotesMaterialEventDataDto {
  @ApiProperty({
    nullable: true,
    type: String,
    example: '00000000-0000-4000-8000-000000000101',
    description:
      'Referencia segura al propietario del material (UUID o identificador externo). Nunca incluye credenciales, tokens ni listas de miembros.',
  })
  ownerId!: string | null;

  @ApiProperty({
    nullable: true,
    type: String,
    example: '00000000-0000-4000-8000-000000000201',
    description:
      'Referencia segura a la operación asíncrona asociada (INGEST, EXTRACT o NORMALIZE) cuando aplica; null en transiciones síncronas como retirada lógica.',
  })
  operationId!: string | null;
}

export class SyncnotesDomainEventEnvelopeDto {
  @ApiProperty({
    example: 'evt-sn-8f1c9a2e4b6d0f3a7c5e1b9d2a4c6e8f',
    description:
      'Identificador único y determinístico del evento de dominio para detección de duplicados por consumidores.',
  })
  eventId!: string;

  @ApiProperty({
    enum: SYNCNOTES_MATERIAL_EVENT_TYPES,
    example: 'syncnotes.material.indexado.v1',
    description:
      'Nombre lógico del evento según el contrato AsyncAPI 3.0.0 de Grupo 1 (syncnotes.material.*.v1).',
  })
  type!: SyncnotesMaterialEventType;

  @ApiProperty({
    example: SYNCNOTES_EVENT_PRODUCER,
    description: 'Servicio productor declarado en el contrato AsyncAPI.',
  })
  producer!: typeof SYNCNOTES_EVENT_PRODUCER;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-14T16:30:00.000Z',
    description: 'Marca temporal ISO-8601 UTC en que ocurrió la transición de dominio.',
  })
  occurredAt!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    example: SYNCNOTES_EVENT_SCHEMA_VERSION,
    description: 'Versión entera del esquema lógico del sobre del evento.',
  })
  schemaVersion!: typeof SYNCNOTES_EVENT_SCHEMA_VERSION;

  @ApiProperty({
    example: '00000000-0000-4000-8000-000000000001',
    description: 'Identificador del material de estudio afectado (materialId).',
  })
  resourceId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    example: 1,
    description:
      'Versión entera positiva del recurso material asociada a la transición publicada (para rechazo de versiones obsoletas).',
  })
  resourceVersion!: number;

  @ApiProperty({
    example: 'corr-00000000-0000-4000-8000-000000000099',
    description:
      'Identificador de correlación propagado desde la solicitud/operación de origen (X-Correlation-Id / X-Request-Id).',
  })
  correlationId!: string;

  @ApiProperty({
    type: () => SyncnotesMaterialEventDataDto,
    description:
      'Carga segura alineada con AsyncAPI 3.0.0 (additionalProperties: false): únicamente referencias seguras (ownerId, operationId), sin bytes de documentos, texto privado, contenido completo, tokens ni credenciales.',
  })
  data!: SyncnotesMaterialEventDataDto;
}
