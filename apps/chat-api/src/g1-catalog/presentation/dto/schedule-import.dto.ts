import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  SYNCACADEMIA_ACADEMIC_TIMEZONE,
  SYNCACADEMIA_ALLOWED_MODALITIES,
} from '../../g1-catalog.constants.js';

const LOCAL_TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Body DTO for `POST /g1/syncacademia/schedule-imports`. */
export class StartScheduleImportDto {
  @ApiProperty({ example: '11111111-1111-4111-8111-111111111111' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  documentId!: string;

  @ApiProperty({ example: 'period-2026-1' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  periodId!: string;

  @ApiPropertyOptional({ example: '22222222-2222-4222-8222-222222222222' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  conversationId?: string;
}

/** Confirmed class entry submitted to `POST /g1/syncacademia/schedule-imports/:importId/confirm`. */
export class ConfirmedScheduleClassDto {
  @ApiProperty({ example: 'CALC-101' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  subjectId!: string;

  @ApiProperty({ nullable: true, type: String, example: 'SEC-A' })
  @ValidateIf((_obj, value) => value !== null)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  courseOfferingId!: string | null;

  @ApiProperty({ example: 'Cálculo I' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  title!: string;

  @ApiProperty({ minimum: 1, maximum: 7, example: 1 })
  @IsInt()
  @Min(1)
  @Max(7)
  dayOfWeek!: number;

  @ApiProperty({ example: '08:00' })
  @IsString()
  @Matches(LOCAL_TIME_PATTERN)
  startLocalTime!: string;

  @ApiProperty({ example: '10:00' })
  @IsString()
  @Matches(LOCAL_TIME_PATTERN)
  endLocalTime!: string;

  @ApiProperty({ enum: [SYNCACADEMIA_ACADEMIC_TIMEZONE], example: SYNCACADEMIA_ACADEMIC_TIMEZONE })
  @IsString()
  @IsIn([SYNCACADEMIA_ACADEMIC_TIMEZONE])
  timeZone!: string;

  @ApiProperty({ example: '2026-01-12' })
  @IsString()
  @Matches(ISO_DATE_PATTERN)
  startsOn!: string;

  @ApiProperty({ example: '2026-06-30' })
  @IsString()
  @Matches(ISO_DATE_PATTERN)
  endsOn!: string;

  @ApiProperty({ nullable: true, type: String, example: 'A-101' })
  @ValidateIf((_obj, value) => value !== null)
  @IsString()
  @MaxLength(256)
  room!: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'Prof. Pérez' })
  @ValidateIf((_obj, value) => value !== null)
  @IsString()
  @MaxLength(256)
  teacher!: string | null;

  @ApiProperty({ enum: SYNCACADEMIA_ALLOWED_MODALITIES, example: 'in_person' })
  @IsString()
  @IsIn(SYNCACADEMIA_ALLOWED_MODALITIES)
  modality!: string;
}

/** Body DTO for `POST /g1/syncacademia/schedule-imports/:importId/confirm`. */
export class ConfirmScheduleImportDto {
  @ApiProperty({ minimum: 1, example: 1 })
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiProperty({ type: [ConfirmedScheduleClassDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ConfirmedScheduleClassDto)
  classes!: ConfirmedScheduleClassDto[];
}
