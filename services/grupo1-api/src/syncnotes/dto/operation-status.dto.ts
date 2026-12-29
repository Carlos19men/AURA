import { ApiProperty } from '@nestjs/swagger';
import { SyncnotesErrorDto } from './import-material.dto.js';

export const SYNCNOTES_OPERATION_STATUSES = [
  'queued',
  'processing',
  'succeeded',
  'failed',
] as const;

export type SyncnotesOperationStatus =
  (typeof SYNCNOTES_OPERATION_STATUSES)[number];

export class OperationResultRefDto {
  @ApiProperty({
    enum: ['material'],
    example: 'material',
    description: 'Tipo de recurso resultante de la operación.',
  })
  kind!: 'material';

  @ApiProperty({
    format: 'uuid',
    description: 'Identificador del material creado o referenciado.',
  })
  resourceId!: string;

  @ApiProperty({
    example: '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001',
    description: 'Ruta relativa del recurso resultante.',
  })
  url!: string;
}

export class OperationStatusDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identificador único de la operación asíncrona.',
  })
  operationId!: string;

  @ApiProperty({
    enum: SYNCNOTES_OPERATION_STATUSES,
    example: 'succeeded',
    description:
      'Estado actual del trabajo asíncrono (queued, processing, succeeded o failed).',
  })
  status!: SyncnotesOperationStatus;

  @ApiProperty({
    example: '/api/v1/syncnotes/operations/00000000-0000-4000-8000-000000000010',
    description: 'Ruta relativa de consulta de estado de esta operación.',
  })
  statusUrl!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Identificador del material privado asociado a la operación.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-12T10:00:00.000Z',
    description: 'Fecha de creación de la operación en formato ISO 8601.',
  })
  createdAt!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-12T10:00:02.000Z',
    description: 'Última marca temporal conocida de transición de estado.',
  })
  updatedAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-12T10:00:01.000Z',
    description:
      'Fecha en que inició el procesamiento asíncrono, o null si aún está en cola.',
  })
  startedAt!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-12T10:00:02.000Z',
    description:
      'Fecha de finalización (succeeded o failed), o null si aún no termina.',
  })
  completedAt!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-19T10:00:00.000Z',
    description:
      'Fecha de expiración de retención de la operación en formato ISO 8601.',
  })
  expiresAt!: string | null;

  @ApiProperty({
    type: () => [OperationResultRefDto],
    description:
      'Referencias a los materiales resultantes cuando la operación finaliza en succeeded; vacío mientras está en curso o si falla.',
  })
  resultRefs!: OperationResultRefDto[];

  @ApiProperty({
    type: () => SyncnotesErrorDto,
    nullable: true,
    example: null,
    description:
      'Detalle estructurado del fallo cuando status es failed; null en el resto de estados.',
  })
  error!: SyncnotesErrorDto | null;
}
