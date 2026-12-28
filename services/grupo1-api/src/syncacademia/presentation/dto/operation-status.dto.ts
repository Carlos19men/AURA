import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AcademicSourceType } from '@prisma/client';
import { ResponseCompleteness } from '../../../common/constants/http.constants.js';
import type { ImportDraft } from '../../domain/import-draft.types.js';
import {
  ImportDraftLifecycle,
  ImportJobChannel,
  ScheduleOperationResponseStatus,
} from '../../domain/syncacademia.enums.js';
import {
  DRAFT_ID_PREFIX,
  DraftFieldName,
  IMPORT_OPERATION_PUBLIC_STATUSES,
  IMPORT_RESULT_KIND_SCHEDULE,
  INITIAL_SOURCE_VERSION,
  ImportProgress,
  LOCAL_EXECUTOR_DOUBLE_WARNING,
  SYNTHETIC_RESULT_REF_PREFIX,
  SyncacademiaSwaggerExample,
  SyncacademiaSwaggerText,
} from '../../syncacademia.constants.js';

/** Reference to a confirmed academic output linked to a succeeded operation. */
export class OperationResultRefDto {
  @ApiProperty({ example: IMPORT_RESULT_KIND_SCHEDULE })
  kind!: string;

  @ApiProperty({
    example: `${SYNTHETIC_RESULT_REF_PREFIX}${SyncacademiaSwaggerExample.OPERATION_ID}`,
  })
  id!: string;

  @ApiProperty({ example: INITIAL_SOURCE_VERSION })
  version!: number;
}

/** Provenance metadata describing the source linked to an operation. */
export class OperationSourceSummaryDto {
  @ApiProperty({
    enum: Object.values(AcademicSourceType),
    example: AcademicSourceType.PDF,
  })
  sourceType!: AcademicSourceType;

  @ApiPropertyOptional({
    nullable: true,
    example: SyncacademiaSwaggerExample.DOCUMENT_ID,
  })
  documentId!: string | null;

  @ApiProperty({
    example: INITIAL_SOURCE_VERSION,
    description: SyncacademiaSwaggerText.OPERATION_SOURCE_VERSION_DESCRIPTION,
  })
  version!: number;

  @ApiProperty({ example: false })
  certified!: boolean;

  @ApiPropertyOptional({
    nullable: true,
    format: 'date-time',
    example: SyncacademiaSwaggerExample.GENERATED_AT,
  })
  validFrom!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    format: 'date-time',
    example: null,
  })
  validUntil!: string | null;
}

/** OpenAPI summary describing ambiguity, conflicts, and draft blockers. */
export class OperationDraftSummaryDto {
  @ApiProperty({
    example: `${DRAFT_ID_PREFIX}${SyncacademiaSwaggerExample.DOCUMENT_ID}-v1`,
  })
  draftId!: string;

  @ApiProperty({
    enum: Object.values(ImportDraftLifecycle),
    example: ImportDraftLifecycle.NEEDS_INPUT,
    description: SyncacademiaSwaggerText.DRAFT_LIFECYCLE_DESCRIPTION,
  })
  lifecycle!: ImportDraftLifecycle;

  @ApiProperty({
    example: false,
    description: SyncacademiaSwaggerText.DRAFT_CAN_CONFIRM_DESCRIPTION,
  })
  canConfirm!: boolean;

  @ApiProperty({
    example: true,
    description: SyncacademiaSwaggerText.DRAFT_REQUIRES_REVIEW_DESCRIPTION,
  })
  requiresReview!: boolean;

  @ApiProperty({ example: 2 })
  itemCount!: number;

  @ApiProperty({ example: 1 })
  blockingCount!: number;

  @ApiProperty({ example: 0 })
  conflictCount!: number;

  @ApiProperty({
    type: [String],
    example: [DraftFieldName.SUBJECT_ID],
  })
  missingFields!: string[];
}

/** Data payload describing the recoverable state of an import operation. */
export class OperationStatusDataDto {
  @ApiProperty({
    example: SyncacademiaSwaggerExample.OPERATION_ID,
    description: SyncacademiaSwaggerText.OPERATION_ID_DESCRIPTION,
  })
  operationId!: string;

  @ApiProperty({
    enum: IMPORT_OPERATION_PUBLIC_STATUSES,
    example: ScheduleOperationResponseStatus.SUCCEEDED,
    description: SyncacademiaSwaggerText.OPERATION_STATUS_DESCRIPTION,
  })
  status!: ScheduleOperationResponseStatus;

  @ApiProperty({
    enum: Object.values(ImportJobChannel),
    example: ImportJobChannel.PDF_SCHEDULE,
    description: SyncacademiaSwaggerText.OPERATION_CHANNEL_DESCRIPTION,
  })
  channel!: ImportJobChannel;

  @ApiProperty({
    example: ImportProgress.COMPLETED,
    description: SyncacademiaSwaggerText.OPERATION_PROGRESS_DESCRIPTION,
  })
  progress!: number;

  @ApiProperty({
    example: SyncacademiaSwaggerExample.REQUEST_ID,
    description: SyncacademiaSwaggerText.OPERATION_CORRELATION_DESCRIPTION,
  })
  correlationId!: string;

  @ApiProperty({
    example: true,
    description: SyncacademiaSwaggerText.OPERATION_CONFIRMED_DESCRIPTION,
  })
  confirmed!: boolean;

  @ApiProperty({
    type: [OperationResultRefDto],
    description: SyncacademiaSwaggerText.OPERATION_RESULT_REFS_DESCRIPTION,
  })
  resultRefs!: OperationResultRefDto[];

  @ApiPropertyOptional({
    type: OperationDraftSummaryDto,
    nullable: true,
    description: SyncacademiaSwaggerText.OPERATION_DRAFT_SUMMARY_DESCRIPTION,
  })
  draftSummary!: OperationDraftSummaryDto | null;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description: 'Unconfirmed import draft with class fields, locators, issues and conflicts for review.',
  })
  draft?: ImportDraft;

  @ApiProperty({ type: OperationSourceSummaryDto })
  source!: OperationSourceSummaryDto;

  @ApiPropertyOptional({ nullable: true, example: null })
  errorCode!: string | null;

  @ApiPropertyOptional({ nullable: true, example: null })
  errorMessage!: string | null;

  @ApiProperty({
    format: 'date-time',
    example: SyncacademiaSwaggerExample.GENERATED_AT,
  })
  createdAt!: string;

  @ApiPropertyOptional({
    nullable: true,
    format: 'date-time',
    example: SyncacademiaSwaggerExample.GENERATED_AT,
  })
  startedAt!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    format: 'date-time',
    example: SyncacademiaSwaggerExample.GENERATED_AT,
  })
  completedAt!: string | null;
}

/** Standard metadata envelope accompanying operation status responses. */
export class OperationStatusResponseMetaDto {
  @ApiProperty({ example: SyncacademiaSwaggerExample.REQUEST_ID })
  requestId!: string;

  @ApiProperty({
    format: 'date-time',
    example: SyncacademiaSwaggerExample.GENERATED_AT,
  })
  generatedAt!: string;

  @ApiProperty({
    enum: [ResponseCompleteness.COMPLETE, ResponseCompleteness.PARTIAL],
    example: ResponseCompleteness.COMPLETE,
  })
  completeness!: ResponseCompleteness;

  @ApiProperty({
    type: [String],
    example: [LOCAL_EXECUTOR_DOUBLE_WARNING],
  })
  warnings!: string[];

  @ApiProperty({
    type: [String],
    example: [],
  })
  missingFields!: string[];
}

/** `{ data, meta }` envelope returned when polling an import operation. */
export class OperationStatusEnvelopeDto {
  @ApiProperty({ type: OperationStatusDataDto })
  data!: OperationStatusDataDto;

  @ApiProperty({ type: OperationStatusResponseMetaDto })
  meta!: OperationStatusResponseMetaDto;
}
