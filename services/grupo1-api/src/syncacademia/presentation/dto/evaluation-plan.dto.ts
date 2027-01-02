import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { EvaluationPlanLimits } from '../../evaluation-plan.constants.js';

/** Request DTO for a single confirmed evaluation item. */
export class EvaluationPlanItemRequestDto {
  @IsString()
  @MinLength(EvaluationPlanLimits.MIN_TEXT_LENGTH)
  @MaxLength(EvaluationPlanLimits.MAX_TEXT_LENGTH)
  title!: string;

  @IsString()
  date!: string;

  @IsOptional()
  @IsString()
  time!: string | null;

  @IsOptional()
  @IsNumber()
  @Min(EvaluationPlanLimits.MIN_WEIGHT)
  @Max(EvaluationPlanLimits.MAX_WEIGHT)
  weight!: number | null;
}

/** Request DTO for POST /api/v1/syncacademia/evaluation-plans. */
export class ConfirmEvaluationPlanRequestDto {
  @IsString()
  @MinLength(EvaluationPlanLimits.MIN_TEXT_LENGTH)
  @MaxLength(EvaluationPlanLimits.MAX_DOCUMENT_ID_LENGTH)
  documentId!: string;

  @IsString()
  @MinLength(EvaluationPlanLimits.MIN_TEXT_LENGTH)
  @MaxLength(EvaluationPlanLimits.MAX_TEXT_LENGTH)
  courseName!: string;

  @IsArray()
  @ArrayMinSize(EvaluationPlanLimits.MIN_EVALUATIONS)
  @ArrayMaxSize(EvaluationPlanLimits.MAX_EVALUATIONS)
  @ValidateNested({ each: true })
  @Type(() => EvaluationPlanItemRequestDto)
  evaluations!: EvaluationPlanItemRequestDto[];
}
