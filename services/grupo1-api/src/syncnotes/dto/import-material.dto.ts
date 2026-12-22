import {
  ApiProperty,
  ApiPropertyOptional,
} from '@nestjs/swagger';

export const SYNCNOTES_IMPORT_PURPOSES = [
  'study',
  'private_study',
  'academic_notes',
  'course_material',
] as const;

export const SYNCNOTES_ALLOWED_MEDIA_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export const SYNCNOTES_ALLOWED_EXTENSIONS = ['.pdf', '.xlsx'] as const;

export class ImportMaterialDto {
  @ApiProperty({
    example: 'document-001',
    description:
      'Referencia autorizada del documento emitida por la plataforma (no URL arbitraria).',
  })
  documentId!: string;

  @ApiProperty({
    description:
      'UUID o identificador externo del propietario representado por la plataforma.',
    format: 'uuid',
  })
  ownerId!: string;

  @ApiProperty({
    example: 'subject-calculo-1',
    description: 'Identificador de la materia asociada al material.',
  })
  subjectId!: string;

  @ApiProperty({
    example: 'period-2026-1',
    description: 'Identificador del período académico asociado al material.',
  })
  periodId!: string;

  @ApiProperty({
    enum: SYNCNOTES_IMPORT_PURPOSES,
    example: 'study',
    description: 'Finalidad declarada para la incorporación del material.',
  })
  purpose!: string;

  @ApiProperty({
    example: 'apuntes-calculo-1.pdf',
    description:
      'Nombre del archivo referenciado sin rutas ni traversal. Si incluye extensión, debe coincidir con mediaType y extension.',
  })
  fileName!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1024,
    example: 245760,
    description:
      'Tamaño declarado del archivo en bytes. Debe cumplir el mínimo técnico (por defecto 1024 bytes) y no exceder el máximo configurable (por defecto 25 MiB).',
  })
  fileSize!: number;

  @ApiPropertyOptional({
    enum: SYNCNOTES_ALLOWED_MEDIA_TYPES,
    example: 'application/pdf',
    description:
      'Tipo MIME declarado (PDF o XLSX). Al menos mediaType o extension debe informarse y ambos deben ser consistentes con fileName.',
  })
  mediaType?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_ALLOWED_EXTENSIONS,
    example: '.pdf',
    description:
      'Extensión declarada (.pdf o .xlsx). Debe ser consistente con mediaType y con fileName.',
  })
  extension?: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description:
      'Metadatos declarados opcionales (por ejemplo title, pageCount para PDF, sheetCount/sheetNames para XLSX, o indicadores de integridad).',
    example: { title: 'Apuntes de Cálculo I', pageCount: 12 },
  })
  metadata?: Record<string, unknown>;
}

export class ImportMaterialAcceptedDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identificador de la operación asíncrona registrada.',
  })
  operationId!: string;

  @ApiProperty({
    enum: ['queued'],
    example: 'queued',
    description: 'Estado inicial de la operación al ser aceptada.',
  })
  status!: 'queued';

  @ApiProperty({
    example: '/api/v1/syncnotes/operations/00000000-0000-4000-8000-000000000010',
    description:
      'Ruta relativa para consultar el estado y resultado de la operación.',
  })
  statusUrl!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Identificador del material privado registrado.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-19T10:00:00.000Z',
    description:
      'Fecha límite de retención del estado de la operación en formato ISO 8601.',
  })
  expiresAt!: string;
}

export class SyncnotesErrorDto {
  @ApiProperty({
    example: 'UNSUPPORTED_FORMAT',
    description:
      'Código estructurado de error (p. ej. FILE_TOO_LARGE, UNSUPPORTED_FORMAT, MEDIA_TYPE_EXTENSION_MISMATCH, INVALID_INPUT).',
  })
  code!: string;

  @ApiProperty({
    example: 'Only PDF and XLSX documents are supported',
    description: 'Descripción legible del motivo del rechazo.',
  })
  message!: string;
}
