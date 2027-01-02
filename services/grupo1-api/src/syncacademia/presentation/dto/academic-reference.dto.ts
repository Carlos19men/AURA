import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  AcademicReferenceValidationMessage,
  EVALUATION_STATE_VALUES,
  MAX_WEIGHT_PERCENT,
  MIN_WEIGHT_PERCENT,
} from '../../academic-reference.constants.js';
import {
  AcademicEvaluationState,
  ReferenceKind,
} from '../../domain/syncacademia.enums.js';
import {
  MAX_TEXT_FIELD_LENGTH,
  MIN_EXPECTED_VERSION,
  MIN_RECORD_VERSION,
  ResourceCatalogValidationMessage,
} from '../../resource-catalog.constants.js';
import { MAX_IDENTIFIER_LENGTH } from '../../syncacademia.constants.js';
import {
  ResourceSourceDto,
  type UpsertResourceReferenceDto,
} from './resource-catalog.dto.js';

/** Evaluation record DTO matching the SyncAcademia OpenAPI `Evaluation` schema. */
export class EvaluationRecordDto {
  @ApiProperty({ maxLength: MAX_IDENTIFIER_LENGTH, example: 'eval-001' })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  evaluationId!: string;

  @ApiProperty({ maxLength: MAX_IDENTIFIER_LENGTH, example: 'subj-101' })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  subjectId!: string;

  @ApiProperty({ maxLength: MAX_IDENTIFIER_LENGTH, example: 'offering-101-a' })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  courseOfferingId!: string;

  @ApiProperty({ maxLength: MAX_IDENTIFIER_LENGTH, example: '2026-2' })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  periodId!: string;

  @ApiProperty({ maxLength: MAX_TEXT_FIELD_LENGTH, example: 'Parcial 1' })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_TEXT_FIELD_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  title!: string;

  @ApiProperty({ format: 'date-time', example: '2026-11-15T14:00:00.000Z' })
  @IsDateString(
    {},
    { message: ResourceCatalogValidationMessage.DATE_TIME_INVALID },
  )
  dueAt!: string;

  @ApiProperty({ maxLength: MAX_TEXT_FIELD_LENGTH, example: 'exam' })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_TEXT_FIELD_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  kind!: string;

  @ApiProperty({
    nullable: true,
    type: Number,
    minimum: MIN_WEIGHT_PERCENT,
    maximum: MAX_WEIGHT_PERCENT,
    example: 25,
  })
  @IsOptional()
  @IsNumber(
    { allowNaN: false, allowInfinity: false },
    { message: AcademicReferenceValidationMessage.WEIGHT_INVALID },
  )
  @Min(MIN_WEIGHT_PERCENT, {
    message: AcademicReferenceValidationMessage.WEIGHT_INVALID,
  })
  @Max(MAX_WEIGHT_PERCENT, {
    message: AcademicReferenceValidationMessage.WEIGHT_INVALID,
  })
  weightPercent!: number | null;

  @ApiProperty({
    enum: EVALUATION_STATE_VALUES,
    example: AcademicEvaluationState.SCHEDULED,
  })
  @IsIn(EVALUATION_STATE_VALUES, {
    message: AcademicReferenceValidationMessage.STATE_INVALID,
  })
  state!: AcademicEvaluationState;

  @ApiProperty({ minimum: MIN_RECORD_VERSION, example: MIN_RECORD_VERSION })
  @IsInt({ message: ResourceCatalogValidationMessage.VERSION_MIN })
  @Min(MIN_RECORD_VERSION, {
    message: ResourceCatalogValidationMessage.VERSION_MIN,
  })
  version!: number;

  @ApiProperty({ type: ResourceSourceDto })
  @IsObject({ message: ResourceCatalogValidationMessage.OBJECT_REQUIRED })
  @ValidateNested()
  @Type(() => ResourceSourceDto)
  source!: ResourceSourceDto;
}

/** Academic date DTO matching the SyncAcademia OpenAPI `AcademicDate` schema. */
export class AcademicDateRecordDto {
  @ApiProperty({ maxLength: MAX_IDENTIFIER_LENGTH, example: 'date-001' })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  academicDateId!: string;

  @ApiProperty({
    maxLength: MAX_TEXT_FIELD_LENGTH,
    example: 'Asueto académico',
  })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_TEXT_FIELD_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  title!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-24T00:00:00.000Z' })
  @IsDateString(
    {},
    { message: ResourceCatalogValidationMessage.DATE_TIME_INVALID },
  )
  startAt!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-25T23:59:59.000Z' })
  @IsDateString(
    {},
    { message: ResourceCatalogValidationMessage.DATE_TIME_INVALID },
  )
  endAt!: string;

  @ApiProperty({ maxLength: MAX_TEXT_FIELD_LENGTH, example: 'Guayana' })
  @IsString({ message: ResourceCatalogValidationMessage.STRING_MUST_BE_STRING })
  @IsNotEmpty({ message: ResourceCatalogValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_TEXT_FIELD_LENGTH, {
    message: ResourceCatalogValidationMessage.STRING_MAX_LENGTH,
  })
  campus!: string;

  @ApiProperty({ type: Boolean, example: true })
  @IsBoolean({ message: AcademicReferenceValidationMessage.BOOLEAN_REQUIRED })
  nonTeaching!: boolean;

  @ApiProperty({ type: ResourceSourceDto })
  @IsObject({ message: ResourceCatalogValidationMessage.OBJECT_REQUIRED })
  @ValidateNested()
  @Type(() => ResourceSourceDto)
  source!: ResourceSourceDto;
}

/** `ReferenceUpsert` branch for `kind: 'evaluation'`. */
export class UpsertEvaluationReferenceDto {
  @ApiProperty({ minimum: MIN_EXPECTED_VERSION, example: MIN_EXPECTED_VERSION })
  @IsInt({
    message: ResourceCatalogValidationMessage.EXPECTED_VERSION_MUST_BE_INT,
  })
  @Min(MIN_EXPECTED_VERSION, {
    message: ResourceCatalogValidationMessage.EXPECTED_VERSION_MIN,
  })
  expectedVersion!: number;

  @ApiProperty({
    enum: [ReferenceKind.EVALUATION],
    example: ReferenceKind.EVALUATION,
  })
  @IsIn([ReferenceKind.EVALUATION], {
    message: AcademicReferenceValidationMessage.UNKNOWN_KIND,
  })
  kind!: typeof ReferenceKind.EVALUATION;

  @ApiProperty({ type: EvaluationRecordDto })
  @IsObject({ message: ResourceCatalogValidationMessage.OBJECT_REQUIRED })
  @ValidateNested()
  @Type(() => EvaluationRecordDto)
  record!: EvaluationRecordDto;
}

/** `ReferenceUpsert` branch for `kind: 'academic_date'`. */
export class UpsertAcademicDateReferenceDto {
  @ApiProperty({ minimum: MIN_EXPECTED_VERSION, example: MIN_EXPECTED_VERSION })
  @IsInt({
    message: ResourceCatalogValidationMessage.EXPECTED_VERSION_MUST_BE_INT,
  })
  @Min(MIN_EXPECTED_VERSION, {
    message: ResourceCatalogValidationMessage.EXPECTED_VERSION_MIN,
  })
  expectedVersion!: number;

  @ApiProperty({
    enum: [ReferenceKind.ACADEMIC_DATE],
    example: ReferenceKind.ACADEMIC_DATE,
  })
  @IsIn([ReferenceKind.ACADEMIC_DATE], {
    message: AcademicReferenceValidationMessage.UNKNOWN_KIND,
  })
  kind!: typeof ReferenceKind.ACADEMIC_DATE;

  @ApiProperty({ type: AcademicDateRecordDto })
  @IsObject({ message: ResourceCatalogValidationMessage.OBJECT_REQUIRED })
  @ValidateNested()
  @Type(() => AcademicDateRecordDto)
  record!: AcademicDateRecordDto;
}

/** Polymorphic request body union matching OpenAPI `ReferenceUpsert`. */
export type UpsertReferenceRequestDto =
  | UpsertResourceReferenceDto
  | UpsertEvaluationReferenceDto
  | UpsertAcademicDateReferenceDto;
