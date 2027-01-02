import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ScheduleClassModality } from '../../domain/syncacademia.enums.js';
import {
  ISO_DATE_PATTERN,
  ISO_DATE_PATTERN_SOURCE,
  LOCAL_TIME_PATTERN,
  LOCAL_TIME_PATTERN_SOURCE,
} from '../../resource-catalog.constants.js';
import {
  MAX_CLASS_TEXT_LENGTH,
  MAX_CONFIRMED_CLASSES,
  MIN_CONFIRMED_CLASSES,
  MIN_SCHEDULE_VERSION,
  SCHEDULE_ALLOWED_TIMEZONES,
  SCHEDULE_CLASS_MODALITIES,
  ScheduleConfirmationSwaggerExample,
  ScheduleConfirmationSwaggerText,
  ScheduleConfirmationValidationMessage,
} from '../../schedule-confirmation.constants.js';
import {
  ACADEMIC_TIMEZONE,
  MAX_IDENTIFIER_LENGTH,
  MIN_IDENTIFIER_LENGTH,
  ScheduleTimeBounds,
} from '../../syncacademia.constants.js';
import { SyncacademiaResponseMetaDto } from './import-schedule.dto.js';

/** Draft class entry returned by GET /api/v1/syncacademia/importaciones/{importId}. */
export class DraftClassDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: ScheduleConfirmationSwaggerExample.SUBJECT_ID,
  })
  subjectId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: ScheduleConfirmationSwaggerExample.COURSE_OFFERING_ID,
  })
  courseOfferingId!: string | null;

  @ApiProperty({ example: ScheduleConfirmationSwaggerExample.CLASS_TITLE })
  title!: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: ScheduleTimeBounds.MIN_ISO_WEEKDAY,
    maximum: ScheduleTimeBounds.MAX_ISO_WEEKDAY,
    example: ScheduleConfirmationSwaggerExample.DAY_OF_WEEK,
  })
  dayOfWeek!: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    pattern: LOCAL_TIME_PATTERN_SOURCE,
    example: ScheduleConfirmationSwaggerExample.START_TIME,
  })
  startLocalTime!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    pattern: LOCAL_TIME_PATTERN_SOURCE,
    example: ScheduleConfirmationSwaggerExample.END_TIME,
  })
  endLocalTime!: string | null;

  @ApiProperty({
    enum: SCHEDULE_ALLOWED_TIMEZONES,
    example: ACADEMIC_TIMEZONE,
  })
  timeZone!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    format: 'date',
    example: ScheduleConfirmationSwaggerExample.STARTS_ON,
  })
  startsOn!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    format: 'date',
    example: ScheduleConfirmationSwaggerExample.ENDS_ON,
  })
  endsOn!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: ScheduleConfirmationSwaggerExample.ROOM,
  })
  room!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: ScheduleConfirmationSwaggerExample.TEACHER,
  })
  teacher!: string | null;

  @ApiProperty({
    enum: SCHEDULE_CLASS_MODALITIES,
    example: ScheduleClassModality.IN_PERSON,
  })
  modality!: ScheduleClassModality;
}

/** Review issue entry returned inside ImportDraft.issues. */
export class DraftIssueDto {
  @ApiProperty({ example: ScheduleConfirmationSwaggerExample.ISSUE_PATH })
  path!: string;

  @ApiProperty({ example: ScheduleConfirmationSwaggerExample.ISSUE_MESSAGE })
  message!: string;
}

/** ImportDraft payload matching the SyncAcademia OpenAPI specification. */
export class ImportDraftDataDto {
  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: ScheduleConfirmationSwaggerExample.IMPORT_ID,
  })
  importId!: string;

  @ApiProperty({
    minimum: MIN_SCHEDULE_VERSION,
    example: MIN_SCHEDULE_VERSION,
    description: ScheduleConfirmationSwaggerText.DRAFT_VERSION_DESCRIPTION,
  })
  version!: number;

  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: ScheduleConfirmationSwaggerExample.PERIOD_ID,
  })
  periodId!: string;

  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: ScheduleConfirmationSwaggerExample.DOCUMENT_ID,
  })
  documentId!: string;

  @ApiProperty({ type: [DraftClassDto] })
  classes!: DraftClassDto[];

  @ApiProperty({ type: [DraftIssueDto] })
  issues!: DraftIssueDto[];
}

/** `{ data, meta }` envelope returned when reading a schedule import draft. */
export class ImportDraftEnvelopeDto {
  @ApiProperty({ type: ImportDraftDataDto })
  data!: ImportDraftDataDto;

  @ApiProperty({ type: SyncacademiaResponseMetaDto })
  meta!: SyncacademiaResponseMetaDto;
}

/** Confirmed class DTO submitted inside ConfirmationRequest. */
export class ConfirmedClassDto {
  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: ScheduleConfirmationSwaggerExample.SUBJECT_ID,
  })
  @IsString({ message: ScheduleConfirmationValidationMessage.STRING_TYPE })
  @IsNotEmpty({ message: ScheduleConfirmationValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ScheduleConfirmationValidationMessage.STRING_MAX_LENGTH,
  })
  subjectId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: ScheduleConfirmationSwaggerExample.COURSE_OFFERING_ID,
  })
  @ValidateIf((_object, value) => value !== null)
  @IsString({ message: ScheduleConfirmationValidationMessage.STRING_TYPE })
  @IsNotEmpty({ message: ScheduleConfirmationValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ScheduleConfirmationValidationMessage.STRING_MAX_LENGTH,
  })
  courseOfferingId!: string | null;

  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_CLASS_TEXT_LENGTH,
    example: ScheduleConfirmationSwaggerExample.CLASS_TITLE,
  })
  @IsString({ message: ScheduleConfirmationValidationMessage.STRING_TYPE })
  @IsNotEmpty({ message: ScheduleConfirmationValidationMessage.STRING_REQUIRED })
  @MaxLength(MAX_CLASS_TEXT_LENGTH, {
    message: ScheduleConfirmationValidationMessage.STRING_MAX_LENGTH,
  })
  title!: string;

  @ApiProperty({
    minimum: ScheduleTimeBounds.MIN_ISO_WEEKDAY,
    maximum: ScheduleTimeBounds.MAX_ISO_WEEKDAY,
    example: ScheduleConfirmationSwaggerExample.DAY_OF_WEEK,
  })
  @IsInt({ message: ScheduleConfirmationValidationMessage.DAY_OF_WEEK_INVALID })
  @Min(ScheduleTimeBounds.MIN_ISO_WEEKDAY, {
    message: ScheduleConfirmationValidationMessage.DAY_OF_WEEK_INVALID,
  })
  @Max(ScheduleTimeBounds.MAX_ISO_WEEKDAY, {
    message: ScheduleConfirmationValidationMessage.DAY_OF_WEEK_INVALID,
  })
  dayOfWeek!: number;

  @ApiProperty({
    pattern: LOCAL_TIME_PATTERN_SOURCE,
    example: ScheduleConfirmationSwaggerExample.START_TIME,
  })
  @IsString({ message: ScheduleConfirmationValidationMessage.STRING_TYPE })
  @Matches(LOCAL_TIME_PATTERN, {
    message: ScheduleConfirmationValidationMessage.LOCAL_TIME_INVALID,
  })
  startLocalTime!: string;

  @ApiProperty({
    pattern: LOCAL_TIME_PATTERN_SOURCE,
    example: ScheduleConfirmationSwaggerExample.END_TIME,
  })
  @IsString({ message: ScheduleConfirmationValidationMessage.STRING_TYPE })
  @Matches(LOCAL_TIME_PATTERN, {
    message: ScheduleConfirmationValidationMessage.LOCAL_TIME_INVALID,
  })
  endLocalTime!: string;

  @ApiProperty({
    enum: SCHEDULE_ALLOWED_TIMEZONES,
    example: ACADEMIC_TIMEZONE,
  })
  @IsString({ message: ScheduleConfirmationValidationMessage.STRING_TYPE })
  @IsIn(SCHEDULE_ALLOWED_TIMEZONES, {
    message: ScheduleConfirmationValidationMessage.TIME_ZONE_INVALID,
  })
  timeZone!: string;

  @ApiProperty({
    format: 'date',
    pattern: ISO_DATE_PATTERN_SOURCE,
    example: ScheduleConfirmationSwaggerExample.STARTS_ON,
  })
  @IsString({ message: ScheduleConfirmationValidationMessage.STRING_TYPE })
  @Matches(ISO_DATE_PATTERN, {
    message: ScheduleConfirmationValidationMessage.DATE_INVALID,
  })
  startsOn!: string;

  @ApiProperty({
    format: 'date',
    pattern: ISO_DATE_PATTERN_SOURCE,
    example: ScheduleConfirmationSwaggerExample.ENDS_ON,
  })
  @IsString({ message: ScheduleConfirmationValidationMessage.STRING_TYPE })
  @Matches(ISO_DATE_PATTERN, {
    message: ScheduleConfirmationValidationMessage.DATE_INVALID,
  })
  endsOn!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: MAX_CLASS_TEXT_LENGTH,
    example: ScheduleConfirmationSwaggerExample.ROOM,
  })
  @ValidateIf((_object, value) => value !== null)
  @IsString({ message: ScheduleConfirmationValidationMessage.STRING_TYPE })
  @MaxLength(MAX_CLASS_TEXT_LENGTH, {
    message: ScheduleConfirmationValidationMessage.STRING_MAX_LENGTH,
  })
  room!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: MAX_CLASS_TEXT_LENGTH,
    example: ScheduleConfirmationSwaggerExample.TEACHER,
  })
  @ValidateIf((_object, value) => value !== null)
  @IsString({ message: ScheduleConfirmationValidationMessage.STRING_TYPE })
  @MaxLength(MAX_CLASS_TEXT_LENGTH, {
    message: ScheduleConfirmationValidationMessage.STRING_MAX_LENGTH,
  })
  teacher!: string | null;

  @ApiProperty({
    enum: SCHEDULE_CLASS_MODALITIES,
    example: ScheduleClassModality.IN_PERSON,
  })
  @IsIn(SCHEDULE_CLASS_MODALITIES, {
    message: ScheduleConfirmationValidationMessage.MODALITY_INVALID,
  })
  modality!: ScheduleClassModality;
}

/** Request DTO for POST /api/v1/syncacademia/importaciones/{importId}/confirmacion. */
export class ConfirmScheduleRequestDto {
  @ApiProperty({
    minimum: MIN_SCHEDULE_VERSION,
    example: MIN_SCHEDULE_VERSION,
  })
  @IsInt({ message: ScheduleConfirmationValidationMessage.EXPECTED_VERSION_INT })
  @Min(MIN_SCHEDULE_VERSION, {
    message: ScheduleConfirmationValidationMessage.EXPECTED_VERSION_MIN,
  })
  expectedVersion!: number;

  @ApiProperty({
    type: [ConfirmedClassDto],
    minItems: MIN_CONFIRMED_CLASSES,
    maxItems: MAX_CONFIRMED_CLASSES,
  })
  @IsArray({ message: ScheduleConfirmationValidationMessage.CLASSES_ARRAY })
  @ArrayMinSize(MIN_CONFIRMED_CLASSES, {
    message: ScheduleConfirmationValidationMessage.CLASSES_MIN_SIZE,
  })
  @ArrayMaxSize(MAX_CONFIRMED_CLASSES, {
    message: ScheduleConfirmationValidationMessage.CLASSES_MAX_SIZE,
  })
  @ValidateNested({ each: true })
  @Type(() => ConfirmedClassDto)
  classes!: ConfirmedClassDto[];
}

/** AcademicLoad payload matching the SyncAcademia OpenAPI specification. */
export class AcademicLoadDataDto {
  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: ScheduleConfirmationSwaggerExample.LOAD_ID,
    description: ScheduleConfirmationSwaggerText.LOAD_ID_DESCRIPTION,
  })
  loadId!: string;

  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: ScheduleConfirmationSwaggerExample.PERIOD_ID,
  })
  periodId!: string;

  @ApiProperty({
    minimum: MIN_SCHEDULE_VERSION,
    example: MIN_SCHEDULE_VERSION,
    description: ScheduleConfirmationSwaggerText.LOAD_VERSION_DESCRIPTION,
  })
  version!: number;

  @ApiProperty({
    format: 'date-time',
    example: ScheduleConfirmationSwaggerExample.CONFIRMED_AT,
    description: ScheduleConfirmationSwaggerText.LOAD_CONFIRMED_AT_DESCRIPTION,
  })
  confirmedAt!: string;
}

/** `{ data, meta }` envelope returned after confirming a schedule import. */
export class AcademicLoadEnvelopeDto {
  @ApiProperty({ type: AcademicLoadDataDto })
  data!: AcademicLoadDataDto;

  @ApiProperty({ type: SyncacademiaResponseMetaDto })
  meta!: SyncacademiaResponseMetaDto;
}
