import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import {
  AgendaLimits,
  AgendaSourceDefaults,
  AgendaSwaggerExample,
  AgendaSwaggerText,
  AgendaValidationMessage,
} from '../../agenda.constants.js';
import {
  ResourceValidationScope,
  ScheduleClassModality,
} from '../../domain/syncacademia.enums.js';
import {
  MIN_SCHEDULE_VERSION,
  SCHEDULE_CLASS_MODALITIES,
} from '../../schedule-confirmation.constants.js';
import {
  MAX_IDENTIFIER_LENGTH,
  MIN_IDENTIFIER_LENGTH,
} from '../../syncacademia.constants.js';
import { SyncacademiaResponseMetaDto } from './import-schedule.dto.js';

/** Query DTO validated by NestJS ValidationPipe for GET /api/v1/syncacademia/agenda. */
export class GetAgendaQueryDto {
  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    description: AgendaSwaggerText.PERIOD_ID_PARAM_DESCRIPTION,
    example: AgendaSwaggerExample.PERIOD_ID,
  })
  @IsString({ message: AgendaValidationMessage.PERIOD_ID_STRING })
  @IsNotEmpty({ message: AgendaValidationMessage.PERIOD_ID_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: AgendaValidationMessage.PERIOD_ID_MAX_LENGTH,
  })
  periodId!: string;

  @ApiProperty({
    format: 'date-time',
    description: AgendaSwaggerText.FROM_PARAM_DESCRIPTION,
    example: AgendaSwaggerExample.FROM,
  })
  @IsString({ message: AgendaValidationMessage.FROM_STRING })
  @IsNotEmpty({ message: AgendaValidationMessage.FROM_REQUIRED })
  @MaxLength(AgendaLimits.MAX_QUERY_TIMESTAMP_LENGTH, {
    message: AgendaValidationMessage.FROM_MAX_LENGTH,
  })
  from!: string;

  @ApiProperty({
    format: 'date-time',
    description: AgendaSwaggerText.TO_PARAM_DESCRIPTION,
    example: AgendaSwaggerExample.TO,
  })
  @IsString({ message: AgendaValidationMessage.TO_STRING })
  @IsNotEmpty({ message: AgendaValidationMessage.TO_REQUIRED })
  @MaxLength(AgendaLimits.MAX_QUERY_TIMESTAMP_LENGTH, {
    message: AgendaValidationMessage.TO_MAX_LENGTH,
  })
  to!: string;
}

/** Source traceability DTO matching the OpenAPI Source schema. */
export class AgendaSourceDto {
  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: AgendaSwaggerExample.SOURCE_ID,
  })
  sourceId!: string;

  @ApiProperty({ example: AgendaSourceDefaults.PERSONAL_SCHEDULE_SOURCE_TITLE })
  title!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: AgendaSwaggerExample.DOCUMENT_ID,
  })
  documentId!: string | null;

  @ApiProperty({
    minimum: MIN_SCHEDULE_VERSION,
    example: MIN_SCHEDULE_VERSION,
  })
  version!: number;

  @ApiProperty({
    format: 'date-time',
    example: AgendaSwaggerExample.REVIEWED_AT,
  })
  reviewedAt!: string;

  @ApiProperty({
    format: 'date',
    example: AgendaSwaggerExample.VALID_FROM,
  })
  validFrom!: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    nullable: true,
    example: AgendaSwaggerExample.VALID_UNTIL,
  })
  validUntil!: string | null;

  @ApiProperty({
    enum: Object.values(ResourceValidationScope),
    example: ResourceValidationScope.PROJECT_REVIEW,
  })
  validationScope!: ResourceValidationScope;
}

/** Concrete class occurrence DTO matching the OpenAPI ClassOccurrence schema. */
export class AgendaClassOccurrenceDto {
  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: AgendaSwaggerExample.CLASS_ID,
  })
  classId!: string;

  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: AgendaSwaggerExample.SUBJECT_ID,
  })
  subjectId!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: AgendaSwaggerExample.COURSE_OFFERING_ID,
  })
  courseOfferingId!: string | null;

  @ApiProperty({ example: AgendaSwaggerExample.CLASS_TITLE })
  title!: string;

  @ApiProperty({
    format: 'date-time',
    example: AgendaSwaggerExample.START_AT,
  })
  startAt!: string;

  @ApiProperty({
    format: 'date-time',
    example: AgendaSwaggerExample.END_AT,
  })
  endAt!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: AgendaSwaggerExample.ROOM,
  })
  room!: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: AgendaSwaggerExample.TEACHER,
  })
  teacher!: string | null;

  @ApiProperty({
    enum: SCHEDULE_CLASS_MODALITIES,
    example: ScheduleClassModality.IN_PERSON,
  })
  modality!: ScheduleClassModality;

  @ApiProperty({ type: AgendaSourceDto })
  source!: AgendaSourceDto;
}

/** Evaluation DTO matching the OpenAPI Evaluation schema. */
export class AgendaEvaluationDto {
  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
  })
  evaluationId!: string;

  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
  })
  subjectId!: string;

  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
  })
  courseOfferingId!: string;

  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
  })
  periodId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ format: 'date-time' })
  dueAt!: string;

  @ApiProperty()
  kind!: string;

  @ApiPropertyOptional({ type: Number, nullable: true })
  weightPercent!: number | null;

  @ApiProperty({ enum: ['scheduled', 'cancelled'] })
  state!: 'scheduled' | 'cancelled';

  @ApiProperty({ minimum: 1 })
  version!: number;

  @ApiProperty({ type: AgendaSourceDto })
  source!: AgendaSourceDto;
}

/** Academic date reference DTO matching the OpenAPI AcademicDate schema. */
export class AgendaAcademicDateDto {
  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
  })
  academicDateId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ format: 'date-time' })
  startAt!: string;

  @ApiProperty({ format: 'date-time' })
  endAt!: string;

  @ApiProperty()
  campus!: string;

  @ApiProperty()
  nonTeaching!: boolean;

  @ApiProperty({ type: AgendaSourceDto })
  source!: AgendaSourceDto;
}

/** Free window DTO matching the OpenAPI FreeWindow schema. */
export class AgendaFreeWindowDto {
  @ApiProperty({ format: 'date' })
  date!: string;

  @ApiProperty({ pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' })
  start!: string;

  @ApiProperty({ pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' })
  end!: string;
}

/** Agenda data payload matching the OpenAPI Agenda schema. */
export class AgendaDataDto {
  @ApiProperty({
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    example: AgendaSwaggerExample.PERIOD_ID,
  })
  periodId!: string;

  @ApiProperty({
    type: [AgendaClassOccurrenceDto],
    description: AgendaSwaggerText.CLASSES_DESCRIPTION,
  })
  classes!: AgendaClassOccurrenceDto[];

  @ApiProperty({
    type: [AgendaEvaluationDto],
    description: AgendaSwaggerText.EVALUATIONS_DESCRIPTION,
  })
  evaluations!: AgendaEvaluationDto[];

  @ApiProperty({
    type: [AgendaAcademicDateDto],
    description: AgendaSwaggerText.ACADEMIC_DATES_DESCRIPTION,
  })
  academicDates!: AgendaAcademicDateDto[];

  @ApiProperty({
    type: [AgendaFreeWindowDto],
  })
  freeWindows!: AgendaFreeWindowDto[];
}

/** Standard `{ data, meta }` envelope returned by GET /api/v1/syncacademia/agenda. */
export class AgendaEnvelopeDto {
  @ApiProperty({ type: AgendaDataDto })
  data!: AgendaDataDto;

  @ApiProperty({ type: SyncacademiaResponseMetaDto })
  meta!: SyncacademiaResponseMetaDto;
}
