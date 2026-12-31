import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  EVALUATION_PLAN_MAX_ITEMS,
  EVALUATION_PLAN_MAX_TEXT_LENGTH,
  EVALUATION_PLAN_MAX_WEIGHT,
  EVALUATION_PLAN_MIN_ITEMS,
  EVALUATION_PLAN_MIN_WEIGHT,
  SAFE_OPAQUE_ID_PATTERN,
} from '../../g1-catalog.constants.js';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HM_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Request DTO for extracting an evaluation plan from an uploaded PDF. */
export class ExtractEvaluationPlanDto {
  @IsString()
  @IsNotEmpty()
  @Matches(SAFE_OPAQUE_ID_PATTERN)
  documentId!: string;
}

/** Evaluation item DTO for confirming an evaluation plan. */
export class EvaluationPlanItemInputDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(EVALUATION_PLAN_MAX_TEXT_LENGTH)
  title!: string;

  @IsString()
  @Matches(ISO_DATE_PATTERN)
  date!: string;

  @IsOptional()
  @IsString()
  @Matches(TIME_HM_PATTERN)
  time!: string | null;

  @IsOptional()
  @IsNumber()
  @Min(EVALUATION_PLAN_MIN_WEIGHT)
  @Max(EVALUATION_PLAN_MAX_WEIGHT)
  weight!: number | null;
}

/** Request DTO for confirming and saving an evaluation plan. */
export class ConfirmEvaluationPlanDto {
  @IsString()
  @IsNotEmpty()
  @Matches(SAFE_OPAQUE_ID_PATTERN)
  documentId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(EVALUATION_PLAN_MAX_TEXT_LENGTH)
  courseName!: string;

  @IsArray()
  @ArrayMinSize(EVALUATION_PLAN_MIN_ITEMS)
  @ArrayMaxSize(EVALUATION_PLAN_MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => EvaluationPlanItemInputDto)
  evaluations!: EvaluationPlanItemInputDto[];
}
