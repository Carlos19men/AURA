import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { IsSafeDocumentReference } from '../validators/is-safe-document-reference.validator.js';

export const SYNCACADEMIA_SCHEDULE_IMPORT_PURPOSES = [
  'academic_schedule_import',
] as const;

export const SYNCACADEMIA_ALLOWED_SCHEDULE_FORMATS = [
  'application/pdf',
] as const;

export const SYNCACADEMIA_MAX_PDF_BYTES = 20 * 1024 * 1024;

/**
 * DTO de entrada para recibir solicitudes de importación de horario mediante documentId autorizado.
 * No incluye studentId ni URLs arbitrarias; la identidad se resuelve únicamente desde el contexto autenticado.
 */
export class ImportScheduleRequestDto {
  @ApiProperty({
    example: 'doc-horario-2026-01',
    minLength: 1,
    maxLength: 128,
    pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$',
    description:
      'Identificador opaco autorizado del documento PDF en almacenamiento. Rechaza URLs arbitrarias y rutas.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @IsSafeDocumentReference()
  documentId!: string;

  @ApiProperty({
    example: '2026-1',
    minLength: 1,
    maxLength: 128,
    description: 'Identificador o código del período académico asociado.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  periodId!: string;

  @ApiProperty({
    enum: SYNCACADEMIA_SCHEDULE_IMPORT_PURPOSES,
    example: 'academic_schedule_import',
    description: 'Finalidad autorizada de la importación de horario.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  purpose!: string;

  @ApiProperty({
    enum: SYNCACADEMIA_ALLOWED_SCHEDULE_FORMATS,
    example: 'application/pdf',
    description: 'Formato MIME declarado del documento de horario.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  declaredFormat!: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    example: { originalFileName: 'horario-2026-1.pdf' },
    description: 'Metadatos declarados opcionales sin credenciales ni secretos.',
  })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class ScheduleImportAcceptedDataDto {
  @ApiProperty({
    example: '00000000-0000-4000-8000-000000000201',
    description: 'Identificador único de la operación asíncrona registrada.',
  })
  operationId!: string;

  @ApiProperty({
    enum: ['queued', 'processing'],
    example: 'queued',
    description: 'Estado inicial de la operación registrada.',
  })
  status!: 'queued' | 'processing';

  @ApiProperty({
    example:
      '/api/v1/syncacademia/operaciones/00000000-0000-4000-8000-000000000201',
    description: 'Ruta relativa para consultar el estado de la operación.',
  })
  statusUrl!: string;
}

export class SyncacademiaResponseMetaDto {
  @ApiProperty({ example: 'req-sa04-001' })
  requestId!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-18T14:00:00.000Z',
  })
  generatedAt!: string;

  @ApiProperty({
    enum: ['complete', 'partial'],
    example: 'complete',
  })
  completeness!: 'complete' | 'partial';

  @ApiProperty({
    type: [String],
    example: [
      'STORAGE_DOUBLE_ACTIVE: Referencia verificada mediante doble local controlado (local_double); sin almacenamiento real ni extracción ejecutada.',
    ],
  })
  warnings!: string[];

  @ApiProperty({
    type: [String],
    example: [],
  })
  missingFields!: string[];
}

export class ScheduleImportAcceptedEnvelopeDto {
  @ApiProperty({ type: ScheduleImportAcceptedDataDto })
  data!: ScheduleImportAcceptedDataDto;

  @ApiProperty({ type: SyncacademiaResponseMetaDto })
  meta!: SyncacademiaResponseMetaDto;
}

export class SyncacademiaProblemDto {
  @ApiProperty({ example: 'about:blank' })
  type!: string;

  @ApiProperty({ example: 'BAD_REQUEST' })
  title!: string;

  @ApiProperty({ example: 400 })
  status!: number;

  @ApiProperty({
    example:
      'documentId must be an authorized opaque reference and must not be an arbitrary URL or path',
  })
  detail!: string;

  @ApiProperty({ example: '/requests/req-sa04-001' })
  instance!: string;

  @ApiProperty({ example: 'BAD_REQUEST' })
  code!: string;

  @ApiProperty({ example: 'req-sa04-001' })
  requestId!: string;

  @ApiProperty({ example: false })
  retryable!: boolean;
}
