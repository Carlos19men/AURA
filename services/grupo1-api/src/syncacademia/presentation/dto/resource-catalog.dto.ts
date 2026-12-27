import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  ReferenceKind,
  ResourceKind,
  ValidationScope,
} from '../../domain/syncacademia.enums.js';
import {
  CARACAS_TIME_ZONE,
  DEFAULT_RESOURCES_LIMIT,
  ISO_DATE_PATTERN,
  ISO_DATE_PATTERN_SOURCE,
  LOCAL_TIME_PATTERN,
  LOCAL_TIME_PATTERN_SOURCE,
  MAX_CURSOR_LENGTH,
  MAX_DAY_OF_WEEK,
  MAX_QUERY_TEXT_LENGTH,
  MAX_RESOURCES_LIMIT,
  MAX_TEXT_FIELD_LENGTH,
  MIN_DAY_OF_WEEK,
  MIN_EXPECTED_VERSION,
  MIN_RECORD_VERSION,
  MIN_RESOURCE_CAPACITY,
  MIN_RESOURCES_LIMIT,
  REFERENCE_KIND_VALUES,
  RESOURCE_KIND_VALUES,
  ResourceCatalogSwaggerExample,
  ResourceCatalogSwaggerText,
  ResourceCatalogValidationMessage,
  VALIDATION_SCOPE_VALUES,
} from '../../resource-catalog.constants.js';
import {
  MAX_IDENTIFIER_LENGTH,
  MIN_IDENTIFIER_LENGTH,
} from '../../syncacademia.constants.js';
import { SyncacademiaResponseMetaDto } from './import-schedule.dto.js';

/** Weekly operating window DTO expressed in local institutional time. */
export class WeeklyWindowDto {
  @ApiProperty({
    minimum: MIN_DAY_OF_WEEK,
    maximum: MAX_DAY_OF_WEEK,
    example: ResourceCatalogSwaggerExample.DAY_OF_WEEK,
  })
  @IsInt({ message: ResourceCatalogValidationMessage.DAY_OF_WEEK_INVALID })
  @Min(MIN_DAY_OF_WEEK, {
    message: ResourceCatalogValidationMessage.DAY_OF_WEEK_INVALID,
  })
  @Max(MAX_DAY_OF_WEEK, {
    message: ResourceCatalogValidationMessage.DAY_OF_WEEK_INVALID,
  })
  dayOfWeek!: number;

  @ApiProperty({
    pattern: LOCAL_TIME_PATTERN_SOURCE,
    example: ResourceCatalogSwaggerExample.START_TIME,
  })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @Matches(LOCAL_TIME_PATTERN, {
    message: ResourceCatalogValidationMessage.LOCAL_TIME_INVALID,
  })
  startLocalTime!: string;

  @ApiProperty({
    pattern: LOCAL_TIME_PATTERN_SOURCE,
    example: ResourceCatalogSwaggerExample.END_TIME,
  })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @Matches(LOCAL_TIME_PATTERN, {
    message: ResourceCatalogValidationMessage.LOCAL_TIME_INVALID,
  })
  endLocalTime!: string;

  @ApiProperty({
    enum: [CARACAS_TIME_ZONE],
    example: CARACAS_TIME_ZONE,
  })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsIn([CARACAS_TIME_ZONE], {
    message: ResourceCatalogValidationMessage.TIME_ZONE_INVALID,
  })
  timeZone!: string;
}

/** Known temporary closure or exception interval DTO. */
export class ResourceExceptionDto {
  @ApiProperty({ format: 'date-time' })
  @IsDateString(
    {},
    { message: ResourceCatalogValidationMessage.DATE_TIME_INVALID },
  )
  startAt!: string;

  @ApiProperty({ format: 'date-time' })
  @IsDateString(
    {},
    { message: ResourceCatalogValidationMessage.DATE_TIME_INVALID },
  )
  endAt!: string;

  @ApiProperty({ maxLength: MAX_TEXT_FIELD_LENGTH })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_TEXT_FIELD_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  reason!: string;
}

/** Provenance and validity metadata DTO for a catalog resource. */
export class ResourceSourceDto {
  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: ResourceCatalogSwaggerExample.SOURCE_ID,
  })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  sourceId!: string;

  @ApiProperty({
    maxLength: MAX_TEXT_FIELD_LENGTH,
    example: ResourceCatalogSwaggerExample.SOURCE_TITLE,
  })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_TEXT_FIELD_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  title!: string;

  @ApiProperty({
    nullable: true,
    type: String,
    example: ResourceCatalogSwaggerExample.DOCUMENT_ID,
  })
  @IsOptional()
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  documentId!: string | null;

  @ApiProperty({ minimum: MIN_RECORD_VERSION, example: MIN_RECORD_VERSION })
  @IsInt({ message: ResourceCatalogValidationMessage.VERSION_MIN })
  @Min(MIN_RECORD_VERSION, {
    message: ResourceCatalogValidationMessage.VERSION_MIN,
  })
  version!: number;

  @ApiProperty({
    format: 'date-time',
    example: ResourceCatalogSwaggerExample.REVIEWED_AT,
  })
  @IsDateString(
    {},
    { message: ResourceCatalogValidationMessage.DATE_TIME_INVALID },
  )
  reviewedAt!: string;

  @ApiProperty({
    format: 'date',
    pattern: ISO_DATE_PATTERN_SOURCE,
    example: ResourceCatalogSwaggerExample.VALID_FROM,
  })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @Matches(ISO_DATE_PATTERN, {
    message: ResourceCatalogValidationMessage.DATE_INVALID,
  })
  validFrom!: string;

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'date',
    pattern: ISO_DATE_PATTERN_SOURCE,
    example: ResourceCatalogSwaggerExample.VALID_UNTIL,
  })
  @IsOptional()
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @Matches(ISO_DATE_PATTERN, {
    message: ResourceCatalogValidationMessage.DATE_INVALID,
  })
  validUntil!: string | null;

  @ApiProperty({
    enum: VALIDATION_SCOPE_VALUES,
    example: ValidationScope.PROJECT_REVIEW,
  })
  @IsIn(VALIDATION_SCOPE_VALUES, {
    message: ResourceCatalogValidationMessage.VALIDATION_SCOPE_INVALID,
  })
  validationScope!: ValidationScope;
}

/** Orientative resource payload DTO matching the SyncAcademia OpenAPI contract. */
export class ResourceRecordDto {
  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: ResourceCatalogSwaggerExample.RESOURCE_ID,
  })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  resourceId!: string;

  @ApiProperty({
    enum: RESOURCE_KIND_VALUES,
    example: ResourceKind.LABORATORY,
  })
  @IsIn(RESOURCE_KIND_VALUES, {
    message: ResourceCatalogValidationMessage.RESOURCE_KIND_INVALID,
  })
  kind!: ResourceKind;

  @ApiProperty({
    maxLength: MAX_TEXT_FIELD_LENGTH,
    example: ResourceCatalogSwaggerExample.RESOURCE_NAME,
  })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_TEXT_FIELD_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  name!: string;

  @ApiProperty({
    maxLength: MAX_TEXT_FIELD_LENGTH,
    example: ResourceCatalogSwaggerExample.CAMPUS,
  })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_TEXT_FIELD_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  campus!: string;

  @ApiProperty({
    maxLength: MAX_TEXT_FIELD_LENGTH,
    example: ResourceCatalogSwaggerExample.LOCATION,
  })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_TEXT_FIELD_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  location!: string;

  @ApiPropertyOptional({
    minimum: MIN_RESOURCE_CAPACITY,
    example: ResourceCatalogSwaggerExample.CAPACITY,
  })
  @IsOptional()
  @IsInt({ message: ResourceCatalogValidationMessage.CAPACITY_INVALID })
  @Min(MIN_RESOURCE_CAPACITY, {
    message: ResourceCatalogValidationMessage.CAPACITY_INVALID,
  })
  capacity?: number;

  @ApiProperty({
    type: [String],
    example: [ResourceCatalogSwaggerExample.CAPABILITY],
  })
  @IsArray({ message: ResourceCatalogValidationMessage.ARRAY_REQUIRED })
  @IsString({
    each: true,
    message: ResourceCatalogValidationMessage.ARRAY_MUST_BE_STRING_ARRAY,
  })
  capabilities!: string[];

  @ApiProperty({ type: [WeeklyWindowDto] })
  @IsArray({ message: ResourceCatalogValidationMessage.ARRAY_REQUIRED })
  @ValidateNested({ each: true })
  @Type(() => WeeklyWindowDto)
  weeklyWindows!: WeeklyWindowDto[];

  @ApiProperty({
    type: [String],
    example: [ResourceCatalogSwaggerExample.CONDITION],
  })
  @IsArray({ message: ResourceCatalogValidationMessage.ARRAY_REQUIRED })
  @IsString({
    each: true,
    message: ResourceCatalogValidationMessage.ARRAY_MUST_BE_STRING_ARRAY,
  })
  conditions!: string[];

  @ApiProperty({ type: Boolean, example: true })
  @IsBoolean({ message: ResourceCatalogValidationMessage.BOOLEAN_REQUIRED })
  requiresOnSiteConfirmation!: boolean;

  @ApiProperty({ type: [ResourceExceptionDto] })
  @IsArray({ message: ResourceCatalogValidationMessage.ARRAY_REQUIRED })
  @ValidateNested({ each: true })
  @Type(() => ResourceExceptionDto)
  knownExceptions!: ResourceExceptionDto[];

  @ApiProperty({ type: ResourceSourceDto })
  @IsObject({ message: ResourceCatalogValidationMessage.OBJECT_REQUIRED })
  @ValidateNested()
  @Type(() => ResourceSourceDto)
  source!: ResourceSourceDto;
}

/** Administrative request DTO for `PUT /api/v1/syncacademia/referencias/{referenceId}`. */
export class UpsertResourceReferenceDto {
  @ApiProperty({ minimum: MIN_EXPECTED_VERSION, example: MIN_EXPECTED_VERSION })
  @IsInt({
    message: ResourceCatalogValidationMessage.EXPECTED_VERSION_MUST_BE_INT,
  })
  @Min(MIN_EXPECTED_VERSION, {
    message: ResourceCatalogValidationMessage.EXPECTED_VERSION_MIN,
  })
  expectedVersion!: number;

  @ApiProperty({
    enum: REFERENCE_KIND_VALUES,
    example: ReferenceKind.RESOURCE,
  })
  @IsIn(REFERENCE_KIND_VALUES, {
    message: ResourceCatalogValidationMessage.REFERENCE_KIND_INVALID,
  })
  kind!: ReferenceKind;

  @ApiProperty({ type: ResourceRecordDto })
  @IsObject({ message: ResourceCatalogValidationMessage.OBJECT_REQUIRED })
  @ValidateNested()
  @Type(() => ResourceRecordDto)
  record!: ResourceRecordDto;
}

/** Query DTO for `GET /api/v1/syncacademia/recursos`. */
export class ListResourcesQueryDto {
  @ApiPropertyOptional({
    enum: RESOURCE_KIND_VALUES,
    description: ResourceCatalogSwaggerText.KIND_QUERY_DESCRIPTION,
  })
  @IsOptional()
  @IsIn(RESOURCE_KIND_VALUES, {
    message: ResourceCatalogValidationMessage.RESOURCE_KIND_INVALID,
  })
  kind?: ResourceKind;

  @ApiPropertyOptional({
    maxLength: MAX_QUERY_TEXT_LENGTH,
    description: ResourceCatalogSwaggerText.CAMPUS_QUERY_DESCRIPTION,
  })
  @IsOptional()
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @MaxLength(MAX_QUERY_TEXT_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  campus?: string;

  @ApiPropertyOptional({
    maxLength: MAX_QUERY_TEXT_LENGTH,
    description: ResourceCatalogSwaggerText.CAPABILITY_QUERY_DESCRIPTION,
  })
  @IsOptional()
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @MaxLength(MAX_QUERY_TEXT_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  capability?: string;

  @ApiPropertyOptional({
    minimum: MIN_RESOURCES_LIMIT,
    maximum: MAX_RESOURCES_LIMIT,
    default: DEFAULT_RESOURCES_LIMIT,
    description: ResourceCatalogSwaggerText.LIMIT_QUERY_DESCRIPTION,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: ResourceCatalogValidationMessage.LIMIT_INVALID })
  @Min(MIN_RESOURCES_LIMIT, {
    message: ResourceCatalogValidationMessage.LIMIT_INVALID,
  })
  @Max(MAX_RESOURCES_LIMIT, {
    message: ResourceCatalogValidationMessage.LIMIT_INVALID,
  })
  limit?: number;

  @ApiPropertyOptional({
    maxLength: MAX_CURSOR_LENGTH,
    description: ResourceCatalogSwaggerText.CURSOR_QUERY_DESCRIPTION,
  })
  @IsOptional()
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @MaxLength(MAX_CURSOR_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  cursor?: string;
}

/** Saved administrative reference metadata DTO. */
export class SavedReferenceDataDto {
  @ApiProperty({ example: ResourceCatalogSwaggerExample.RESOURCE_ID })
  referenceId!: string;

  @ApiProperty({ enum: REFERENCE_KIND_VALUES, example: ReferenceKind.RESOURCE })
  kind!: ReferenceKind;

  @ApiProperty({ minimum: MIN_RECORD_VERSION, example: MIN_RECORD_VERSION })
  version!: number;

  @ApiProperty({
    format: 'date-time',
    example: ResourceCatalogSwaggerExample.UPDATED_AT,
  })
  updatedAt!: string;
}

/** `{ data, meta }` envelope returned after updating a reference. */
export class ReferenceRecordEnvelopeDto {
  @ApiProperty({ type: SavedReferenceDataDto })
  data!: SavedReferenceDataDto;

  @ApiProperty({ type: SyncacademiaResponseMetaDto })
  meta!: SyncacademiaResponseMetaDto;
}

/** Cursor pagination metadata DTO. */
export class ResourcePageCursorDto {
  @ApiProperty({ nullable: true, type: String, example: null })
  nextCursor!: string | null;
}

/** Paginated resource list payload DTO. */
export class ResourcePageDataDto {
  @ApiProperty({ type: [ResourceRecordDto] })
  items!: ResourceRecordDto[];

  @ApiProperty({ type: ResourcePageCursorDto })
  page!: ResourcePageCursorDto;
}

/** `{ data, meta }` envelope returned by `GET /api/v1/syncacademia/recursos`. */
export class ResourcePageEnvelopeDto {
  @ApiProperty({ type: ResourcePageDataDto })
  data!: ResourcePageDataDto;

  @ApiProperty({ type: SyncacademiaResponseMetaDto })
  meta!: SyncacademiaResponseMetaDto;
}
