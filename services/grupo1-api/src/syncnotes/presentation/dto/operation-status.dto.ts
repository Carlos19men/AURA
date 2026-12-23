import { ApiProperty } from '@nestjs/swagger';
import {
  SYNCNOTES_OPERATION_STATUSES,
  SYNCNOTES_RESULT_REF_KINDS,
  SyncnotesSwaggerExample,
  type SyncnotesOperationStatus,
} from '../../syncnotes.constants.js';
import { SyncnotesErrorDto } from './import-material.dto.js';

export { SYNCNOTES_OPERATION_STATUSES, type SyncnotesOperationStatus };

/** Reference to a resource produced by an asynchronous operation. */
export class OperationResultRefDto {
  @ApiProperty({
    enum: SYNCNOTES_RESULT_REF_KINDS,
    example: SYNCNOTES_RESULT_REF_KINDS[0],
    description: 'Kind of resource produced by the operation.',
  })
  kind!: 'material';

  @ApiProperty({
    format: 'uuid',
    description: 'Identifier of the created or referenced material.',
  })
  resourceId!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.MATERIAL_URL,
    description: 'Relative path of the resulting resource.',
  })
  url!: string;
}

/** Persisted status payload for an asynchronous SyncNotes operation. */
export class OperationStatusDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Unique identifier of the asynchronous operation.',
  })
  operationId!: string;

  @ApiProperty({
    enum: SYNCNOTES_OPERATION_STATUSES,
    example: SYNCNOTES_OPERATION_STATUSES[2],
    description:
      'Current job state (queued, processing, succeeded, or failed).',
  })
  status!: SyncnotesOperationStatus;

  @ApiProperty({
    example: SyncnotesSwaggerExample.OPERATION_URL,
    description: 'Relative polling path for this operation status.',
  })
  statusUrl!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Identifier of the private material bound to the operation.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'date-time',
    example: SyncnotesSwaggerExample.CREATED_AT,
    description: 'Operation creation timestamp in ISO 8601 format.',
  })
  createdAt!: string;

  @ApiProperty({
    format: 'date-time',
    example: SyncnotesSwaggerExample.COMPLETED_AT,
    description: 'Last known state transition timestamp.',
  })
  updatedAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: SyncnotesSwaggerExample.STARTED_AT,
    description: 'Timestamp when asynchronous processing started, or null.',
  })
  startedAt!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: SyncnotesSwaggerExample.COMPLETED_AT,
    description:
      'Completion timestamp (succeeded or failed), or null while running.',
  })
  completedAt!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: SyncnotesSwaggerExample.EXPIRES_AT,
    description: 'Operation retention expiration timestamp in ISO 8601 format.',
  })
  expiresAt!: string | null;

  @ApiProperty({
    type: () => [OperationResultRefDto],
    description:
      'References to resulting materials when status is succeeded; empty ' +
      'otherwise.',
  })
  resultRefs!: OperationResultRefDto[];

  @ApiProperty({
    type: () => SyncnotesErrorDto,
    nullable: true,
    example: null,
    description:
      'Structured failure detail when status is failed; null in other states.',
  })
  error!: SyncnotesErrorDto | null;
}
