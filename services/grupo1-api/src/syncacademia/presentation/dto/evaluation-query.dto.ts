import { ApiProperty } from '@nestjs/swagger';
import {
  AcademicEvaluationState,
  ResourceValidationScope,
} from '../../domain/syncacademia.enums.js';
import { SyncacademiaResponseMetaDto } from './import-schedule.dto.js';

/** Source provenance DTO matching the OpenAPI `Source` schema. */
export class EvaluationSourceDto {
  @ApiProperty({ example: 'src-eval-01' })
  sourceId!: string;

  @ApiProperty({ example: 'Plan de evaluación oficial' })
  title!: string;

  @ApiProperty({ nullable: true, type: String, example: 'doc-eval-01' })
  documentId!: string | null;

  @ApiProperty({ minimum: 1, example: 1 })
  version!: number;

  @ApiProperty({ format: 'date-time', example: '2026-10-01T12:00:00.000Z' })
  reviewedAt!: string;

  @ApiProperty({ format: 'date', example: '2026-09-01' })
  validFrom!: string;

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'date',
    example: '2027-02-28',
  })
  validUntil!: string | null;

  @ApiProperty({
    enum: [
      ResourceValidationScope.PROJECT_REVIEW,
      ResourceValidationScope.INSTITUTIONAL_DOCUMENT,
    ],
  })
  validationScope!: ResourceValidationScope;
}

/** Evaluation payload DTO matching the OpenAPI `Evaluation` schema. */
export class EvaluationResponseDataDto {
  @ApiProperty({ example: 'eval-sa12-001' })
  evaluationId!: string;

  @ApiProperty({ example: 'subj-101' })
  subjectId!: string;

  @ApiProperty({ example: 'off-101-a' })
  courseOfferingId!: string;

  @ApiProperty({ example: '2026-2' })
  periodId!: string;

  @ApiProperty({ example: 'Parcial 1' })
  title!: string;

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'date-time',
    example: '2026-11-15T14:00:00.000Z',
  })
  dueAt!: string | null;

  @ApiProperty({ example: 'exam' })
  kind!: string;

  @ApiProperty({ nullable: true, type: Number, minimum: 0, maximum: 100 })
  weightPercent!: number | null;

  @ApiProperty({
    enum: [
      AcademicEvaluationState.SCHEDULED,
      AcademicEvaluationState.CANCELLED,
    ],
  })
  state!: AcademicEvaluationState;

  @ApiProperty({ minimum: 1, example: 1 })
  version!: number;

  @ApiProperty({ type: EvaluationSourceDto })
  source!: EvaluationSourceDto;
}

/** `{ data, meta }` envelope returned by `GET /evaluaciones/{evaluationId}`. */
export class EvaluationResponseEnvelopeDto {
  @ApiProperty({ type: EvaluationResponseDataDto })
  data!: EvaluationResponseDataDto;

  @ApiProperty({ type: SyncacademiaResponseMetaDto })
  meta!: SyncacademiaResponseMetaDto;
}
