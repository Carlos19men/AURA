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

export class ImportMaterialDto {
  @ApiProperty({ example: 'document-001' })
  documentId!: string;

  @ApiProperty({
    description: 'UUID del propietario representado por la plataforma.',
    format: 'uuid',
  })
  ownerId!: string;

  @ApiProperty({ example: 'subject-calculo-1' })
  subjectId!: string;

  @ApiProperty({ example: 'period-2026-1' })
  periodId!: string;

  @ApiProperty({ enum: SYNCNOTES_IMPORT_PURPOSES, example: 'study' })
  purpose!: string;

  @ApiPropertyOptional({
    examples: ['application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  })
  mediaType?: string;

  @ApiPropertyOptional({ examples: ['.pdf', '.xlsx'] })
  extension?: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    example: { title: 'Apuntes de Cálculo I' },
  })
  metadata?: Record<string, unknown>;
}

export class ImportMaterialAcceptedDto {
  @ApiProperty({ format: 'uuid' })
  operationId!: string;

  @ApiProperty({ example: 'queued' })
  status!: 'queued';

  @ApiProperty({ format: 'uuid' })
  materialId!: string;
}

export class SyncnotesErrorDto {
  @ApiProperty({ example: 'UNSUPPORTED_FORMAT' })
  code!: string;

  @ApiProperty({ example: 'Only PDF and XLSX documents are supported' })
  message!: string;
}
