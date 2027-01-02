import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import {
  G1ValidationBounds,
  SYNCACADEMIA_ALLOWED_EVALUATION_STATES,
  SYNCACADEMIA_ALLOWED_MODALITIES,
} from '../../g1-catalog.constants.js';
import {
  AcademicResourceMetaDto,
  AcademicResourceSourceDto,
} from './academic-resources.dto.js';

/** Query DTO validated by NestJS ValidationPipe for GET /g1/syncacademia/agenda. */
export class QueryAcademicAgendaDto {
  @ApiProperty({
    maxLength: G1ValidationBounds.MAX_ID_LENGTH,
    description: 'Academic period identifier.',
    example: 'period-2026-1',
  })
  @IsString()
  @IsNotEmpty({ message: 'periodId must not be empty.' })
  @MaxLength(G1ValidationBounds.MAX_ID_LENGTH)
  periodId!: string;

  @ApiProperty({
    format: 'date-time',
    description: 'Inclusive ISO-8601 start date-time.',
    example: '2026-12-07T00:00:00-04:00',
  })
  @IsString()
  @IsISO8601({}, { message: 'from must be a valid ISO-8601 date-time string.' })
  from!: string;

  @ApiProperty({
    format: 'date-time',
    description: 'Inclusive ISO-8601 end date-time (maximum 31 days after from).',
    example: '2026-12-13T23:59:59-04:00',
  })
  @IsString()
  @IsISO8601({}, { message: 'to must be a valid ISO-8601 date-time string.' })
  to!: string;
}

/** Confirmed class occurrence returned by GET /g1/syncacademia/agenda. */
export class AcademicAgendaClassDto {
  @ApiProperty({ example: 'class-001' })
  classId!: string;

  @ApiProperty({ example: 'subject-calculo-1' })
  subjectId!: string;

  @ApiPropertyOptional({ nullable: true, example: 'offering-001' })
  courseOfferingId!: string | null;

  @ApiProperty({ example: 'Cálculo I' })
  title!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-08T10:00:00-04:00' })
  startAt!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-08T12:00:00-04:00' })
  endAt!: string;

  @ApiPropertyOptional({ nullable: true, example: 'A-204' })
  room!: string | null;

  @ApiPropertyOptional({ nullable: true, example: null })
  teacher!: string | null;

  @ApiProperty({ enum: SYNCACADEMIA_ALLOWED_MODALITIES, example: 'in_person' })
  modality!: (typeof SYNCACADEMIA_ALLOWED_MODALITIES)[number];

  @ApiProperty({ type: AcademicResourceSourceDto })
  source!: AcademicResourceSourceDto;
}

/** Scheduled or cancelled evaluation returned by GET /g1/syncacademia/agenda. */
export class AcademicAgendaEvaluationDto {
  @ApiProperty({ example: 'eval-001' })
  evaluationId!: string;

  @ApiProperty({ example: 'subject-calculo-1' })
  subjectId!: string;

  @ApiProperty({ example: 'offering-001' })
  courseOfferingId!: string;

  @ApiProperty({ example: 'period-2026-1' })
  periodId!: string;

  @ApiProperty({ example: 'Taller 1' })
  title!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-11T16:00:00-04:00' })
  dueAt!: string;

  @ApiProperty({ example: 'workshop' })
  kind!: string;

  @ApiPropertyOptional({ nullable: true, example: 15 })
  weightPercent!: number | null;

  @ApiProperty({ enum: SYNCACADEMIA_ALLOWED_EVALUATION_STATES, example: 'scheduled' })
  state!: (typeof SYNCACADEMIA_ALLOWED_EVALUATION_STATES)[number];

  @ApiProperty({ minimum: 1, example: 1 })
  version!: number;

  @ApiProperty({ type: AcademicResourceSourceDto })
  source!: AcademicResourceSourceDto;
}

/** Institutional academic calendar date returned by GET /g1/syncacademia/agenda. */
export class AcademicAgendaDateDto {
  @ApiProperty({ example: 'date-001' })
  academicDateId!: string;

  @ApiProperty({ example: 'Inicio de clases' })
  title!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-07T00:00:00-04:00' })
  startAt!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-07T23:59:59-04:00' })
  endAt!: string;

  @ApiProperty({ example: 'Guayana' })
  campus!: string;

  @ApiProperty({ example: false })
  nonTeaching!: boolean;

  @ApiProperty({ type: AcademicResourceSourceDto })
  source!: AcademicResourceSourceDto;
}

/** Data section of GET /g1/syncacademia/agenda. */
export class AcademicAgendaDataDto {
  @ApiProperty({ example: 'period-2026-1' })
  periodId!: string;

  @ApiProperty({ type: [AcademicAgendaClassDto] })
  classes!: AcademicAgendaClassDto[];

  @ApiProperty({ type: [AcademicAgendaEvaluationDto] })
  evaluations!: AcademicAgendaEvaluationDto[];

  @ApiProperty({ type: [AcademicAgendaDateDto] })
  academicDates!: AcademicAgendaDateDto[];
}

/** Standard `{ data, meta }` envelope returned by GET /g1/syncacademia/agenda. */
export class AcademicAgendaResponseDto {
  @ApiProperty({ type: AcademicAgendaDataDto })
  data!: AcademicAgendaDataDto;

  @ApiProperty({ type: AcademicResourceMetaDto })
  meta!: AcademicResourceMetaDto;
}
