import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  G1ValidationBounds,
  SYNCACADEMIA_ACADEMIC_TIMEZONE,
  SYNCACADEMIA_ALLOWED_COMPLETENESS,
  SYNCACADEMIA_ALLOWED_RESOURCE_KINDS,
  SYNCACADEMIA_ALLOWED_VALIDATION_SCOPES,
} from '../../g1-catalog.constants.js';

const UNSIGNED_INT_PATTERN = /^\d+$/;

function transformQueryInt({ value }: { value: unknown }): unknown {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string' && UNSIGNED_INT_PATTERN.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  return value;
}

/** Query DTO validated by NestJS ValidationPipe for GET /g1/syncacademia/resources. */
export class QueryAcademicResourcesDto {
  @ApiPropertyOptional({
    enum: SYNCACADEMIA_ALLOWED_RESOURCE_KINDS,
    description: 'Optional institutional resource kind filter.',
    example: 'laboratory',
  })
  @IsOptional()
  @IsString()
  @IsIn(SYNCACADEMIA_ALLOWED_RESOURCE_KINDS, {
    message: 'kind must be one of: laboratory, library, study_room.',
  })
  kind?: (typeof SYNCACADEMIA_ALLOWED_RESOURCE_KINDS)[number];

  @ApiPropertyOptional({
    maxLength: G1ValidationBounds.MAX_RESOURCE_FILTER_LENGTH,
    description: 'Optional campus filter.',
    example: 'Guayana',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'campus must not be empty.' })
  @MaxLength(G1ValidationBounds.MAX_RESOURCE_FILTER_LENGTH)
  campus?: string;

  @ApiPropertyOptional({
    maxLength: G1ValidationBounds.MAX_RESOURCE_FILTER_LENGTH,
    description: 'Optional capability filter.',
    example: 'pc_linux',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'capability must not be empty.' })
  @MaxLength(G1ValidationBounds.MAX_RESOURCE_FILTER_LENGTH)
  capability?: string;

  @ApiPropertyOptional({
    type: Number,
    minimum: G1ValidationBounds.MIN_LIST_LIMIT,
    maximum: G1ValidationBounds.MAX_LIST_LIMIT,
    default: 20,
    description: 'Maximum number of institutional resources to return (1..100).',
    example: 20,
  })
  @IsOptional()
  @Transform(transformQueryInt)
  @IsInt({ message: 'limit must be an integer between 1 and 100.' })
  @Min(G1ValidationBounds.MIN_LIST_LIMIT, {
    message: 'limit must be an integer between 1 and 100.',
  })
  @Max(G1ValidationBounds.MAX_LIST_LIMIT, {
    message: 'limit must be an integer between 1 and 100.',
  })
  limit?: number;

  @ApiPropertyOptional({
    maxLength: G1ValidationBounds.MAX_CURSOR_LENGTH,
    description: 'Opaque pagination cursor returned by a previous page.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'cursor must not be empty.' })
  @MaxLength(G1ValidationBounds.MAX_CURSOR_LENGTH)
  cursor?: string;
}

/** Ordinary weekly availability window in America/Caracas local time. */
export class AcademicResourceWeeklyWindowDto {
  @ApiProperty({ minimum: 1, maximum: 7, example: 2 })
  dayOfWeek!: number;

  @ApiProperty({ example: '14:00' })
  startLocalTime!: string;

  @ApiProperty({ example: '16:00' })
  endLocalTime!: string;

  @ApiProperty({ example: SYNCACADEMIA_ACADEMIC_TIMEZONE })
  timeZone!: typeof SYNCACADEMIA_ACADEMIC_TIMEZONE;
}

/** Known extraordinary schedule exception attached to an institutional resource. */
export class AcademicResourceKnownExceptionDto {
  @ApiProperty({ format: 'date-time', example: '2026-12-24T00:00:00.000Z' })
  startAt!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-25T23:59:59.000Z' })
  endAt!: string;

  @ApiProperty({ example: 'Receso institucional' })
  reason!: string;
}

/** Source traceability metadata accompanying an institutional resource. */
export class AcademicResourceSourceDto {
  @ApiProperty({ example: '00000000-0000-4000-8000-000000000105' })
  sourceId!: string;

  @ApiProperty({ example: 'Guía referencial de laboratorios (fixture)' })
  title!: string;

  @ApiPropertyOptional({ nullable: true, example: 'fixture-library-manual-001' })
  documentId!: string | null;

  @ApiProperty({ minimum: 1, example: 1 })
  version!: number;

  @ApiProperty({ format: 'date-time', example: '2026-01-10T14:00:00.000Z' })
  reviewedAt!: string;

  @ApiProperty({ format: 'date', example: '2026-01-01' })
  validFrom!: string;

  @ApiPropertyOptional({ format: 'date', nullable: true, example: '2026-12-31' })
  validUntil!: string | null;

  @ApiProperty({
    enum: SYNCACADEMIA_ALLOWED_VALIDATION_SCOPES,
    example: 'project_review',
  })
  validationScope!: (typeof SYNCACADEMIA_ALLOWED_VALIDATION_SCOPES)[number];
}

/** Guidance-only institutional academic resource returned by SyncAcademia. */
export class AcademicResourceItemDto {
  @ApiProperty({ example: '00000000-0000-4000-8000-000000000108' })
  resourceId!: string;

  @ApiProperty({
    enum: SYNCACADEMIA_ALLOWED_RESOURCE_KINDS,
    example: 'laboratory',
  })
  kind!: (typeof SYNCACADEMIA_ALLOWED_RESOURCE_KINDS)[number];

  @ApiProperty({ example: 'Laboratorio de Computación 1' })
  name!: string;

  @ApiProperty({ example: 'Guayana' })
  campus!: string;

  @ApiProperty({ example: 'Módulo B, Piso 1' })
  location!: string;

  @ApiPropertyOptional({ example: 30 })
  capacity?: number;

  @ApiProperty({ type: [String], example: ['pc_linux', 'proyector'] })
  capabilities!: string[];

  @ApiProperty({ type: [AcademicResourceWeeklyWindowDto] })
  weeklyWindows!: AcademicResourceWeeklyWindowDto[];

  @ApiProperty({
    type: [String],
    example: ['Confirmar disponibilidad presencialmente con el encargado.'],
  })
  conditions!: string[];

  @ApiProperty({ example: true })
  requiresOnSiteConfirmation!: true;

  @ApiProperty({ type: [AcademicResourceKnownExceptionDto] })
  knownExceptions!: AcademicResourceKnownExceptionDto[];

  @ApiProperty({ type: AcademicResourceSourceDto })
  source!: AcademicResourceSourceDto;
}

/** Pagination cursor block for SyncAcademia resource listings. */
export class AcademicResourcePageDto {
  @ApiPropertyOptional({ nullable: true, example: null })
  nextCursor!: string | null;
}

/** Data section of GET /g1/syncacademia/resources. */
export class AcademicResourcePageDataDto {
  @ApiProperty({ type: [AcademicResourceItemDto] })
  items!: AcademicResourceItemDto[];

  @ApiProperty({ type: AcademicResourcePageDto })
  page!: AcademicResourcePageDto;
}

/** Response metadata block returned by SyncAcademia. */
export class AcademicResourceMetaDto {
  @ApiProperty({ example: 'req-chat11-001' })
  requestId!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-28T17:00:00.000Z' })
  generatedAt!: string;

  @ApiProperty({
    enum: SYNCACADEMIA_ALLOWED_COMPLETENESS,
    example: 'complete',
  })
  completeness!: (typeof SYNCACADEMIA_ALLOWED_COMPLETENESS)[number];

  @ApiProperty({ type: [String], example: [] })
  warnings!: string[];

  @ApiProperty({ type: [String], example: [] })
  missingFields!: string[];
}

/** Standard `{ data, meta }` envelope returned by GET /g1/syncacademia/resources. */
export class AcademicResourcesResponseDto {
  @ApiProperty({ type: AcademicResourcePageDataDto })
  data!: AcademicResourcePageDataDto;

  @ApiProperty({ type: AcademicResourceMetaDto })
  meta!: AcademicResourceMetaDto;
}

/** Standardized error response returned by G1 catalog HTTP endpoints. */
export class G1ApiErrorResponseDto {
  @ApiProperty({ example: 'G1_INVALID_INPUT' })
  code!: string;

  @ApiProperty({
    example: 'The arguments provided for the Grupo 1 operation failed contract validation.',
  })
  message!: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    example: { operationId: 'syncacademia_consultar_recursos' },
  })
  details?: Record<string, unknown>;
}
