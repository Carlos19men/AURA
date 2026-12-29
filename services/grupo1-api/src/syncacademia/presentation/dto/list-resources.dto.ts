import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  AcademicResourceKind,
  ResourceValidationScope,
} from '../../domain/syncacademia.enums.js';
import {
  ACADEMIC_TIMEZONE,
  ResourceCatalogDefaults,
} from '../../syncacademia.constants.js';
import { SyncacademiaResponseMetaDto } from './import-schedule.dto.js';

const ALLOWED_RESOURCE_KINDS = Object.values(AcademicResourceKind);
const RESOURCE_LIMIT_STRING_PATTERN = /^(?:[1-9]|[1-9]\d|100)$/;

/** Query DTO validated by NestJS ValidationPipe for GET /api/v1/syncacademia/recursos. */
export class ListAcademicResourcesQueryDto {
  @ApiPropertyOptional({
    enum: ALLOWED_RESOURCE_KINDS,
    description: 'Optional institutional resource category filter.',
    example: AcademicResourceKind.LABORATORY,
  })
  @IsOptional()
  @IsString()
  @IsIn(ALLOWED_RESOURCE_KINDS, {
    message: 'kind must be one of: laboratory, library, study_room.',
  })
  kind?: string;

  @ApiPropertyOptional({
    maxLength: ResourceCatalogDefaults.MAX_FILTER_LENGTH,
    description: 'Optional campus filter (case-insensitive match).',
    example: 'Guayana',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'campus must not be empty.' })
  @MaxLength(ResourceCatalogDefaults.MAX_FILTER_LENGTH)
  campus?: string;

  @ApiPropertyOptional({
    maxLength: ResourceCatalogDefaults.MAX_FILTER_LENGTH,
    description: 'Optional resource capability filter.',
    example: 'pc_linux',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'capability must not be empty.' })
  @MaxLength(ResourceCatalogDefaults.MAX_FILTER_LENGTH)
  capability?: string;

  @ApiPropertyOptional({
    type: Number,
    minimum: ResourceCatalogDefaults.MIN_LIMIT,
    maximum: ResourceCatalogDefaults.MAX_LIMIT,
    default: ResourceCatalogDefaults.DEFAULT_LIMIT,
    description: 'Maximum number of resources to return per page (1..100).',
    example: 20,
  })
  @IsOptional()
  @IsString()
  @Matches(RESOURCE_LIMIT_STRING_PATTERN, {
    message: 'limit must be an integer between 1 and 100.',
  })
  limit?: string;

  @ApiPropertyOptional({
    maxLength: ResourceCatalogDefaults.MAX_CURSOR_LENGTH,
    description: 'Opaque pagination cursor returned by a previous page.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'cursor must not be empty.' })
  @MaxLength(ResourceCatalogDefaults.MAX_CURSOR_LENGTH)
  cursor?: string;
}

/** Ordinary weekly availability window in America/Caracas. */
export class AcademicResourceWeeklyWindowDto {
  @ApiProperty({ minimum: 1, maximum: 7, example: 2 })
  dayOfWeek!: number;

  @ApiProperty({ example: '14:00' })
  startLocalTime!: string;

  @ApiProperty({ example: '16:00' })
  endLocalTime!: string;

  @ApiProperty({ example: ACADEMIC_TIMEZONE })
  timeZone!: typeof ACADEMIC_TIMEZONE;
}

/** Known extraordinary exception affecting an institutional resource. */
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
    enum: Object.values(ResourceValidationScope),
    example: ResourceValidationScope.PROJECT_REVIEW,
  })
  validationScope!: ResourceValidationScope;
}

/** Guidance-only institutional resource item DTO. */
export class AcademicResourceDto {
  @ApiProperty({ example: '00000000-0000-4000-8000-000000000108' })
  resourceId!: string;

  @ApiProperty({
    enum: ALLOWED_RESOURCE_KINDS,
    example: AcademicResourceKind.LABORATORY,
  })
  kind!: AcademicResourceKind;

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
    example: ['Confirmar disponibilidad presencialmente antes de asistir.'],
  })
  conditions!: string[];

  @ApiProperty({ example: true })
  requiresOnSiteConfirmation!: true;

  @ApiProperty({ type: [AcademicResourceKnownExceptionDto] })
  knownExceptions!: AcademicResourceKnownExceptionDto[];

  @ApiProperty({ type: AcademicResourceSourceDto })
  source!: AcademicResourceSourceDto;
}

/** Cursor pagination metadata for resource listings. */
export class AcademicResourcePageCursorDto {
  @ApiPropertyOptional({ nullable: true, example: null })
  nextCursor!: string | null;
}

/** Data payload of GET /api/v1/syncacademia/recursos. */
export class AcademicResourcePageDataDto {
  @ApiProperty({ type: [AcademicResourceDto] })
  items!: AcademicResourceDto[];

  @ApiProperty({ type: AcademicResourcePageCursorDto })
  page!: AcademicResourcePageCursorDto;
}

/** Standard `{ data, meta }` envelope returned by GET /api/v1/syncacademia/recursos. */
export class AcademicResourceListEnvelopeDto {
  @ApiProperty({ type: AcademicResourcePageDataDto })
  data!: AcademicResourcePageDataDto;

  @ApiProperty({ type: SyncacademiaResponseMetaDto })
  meta!: SyncacademiaResponseMetaDto;
}
