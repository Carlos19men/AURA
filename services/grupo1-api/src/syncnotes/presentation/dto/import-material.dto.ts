import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MimeType } from '../../../common/constants/http.constants.js';
import {
  MIN_IMPORT_FILE_SIZE_BYTES,
  SYNCNOTES_ALLOWED_EXTENSIONS,
  SYNCNOTES_ALLOWED_MEDIA_TYPES,
  SYNCNOTES_IMPORT_PURPOSES,
  SYNCNOTES_QUEUED_OPERATION_STATUS,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesSwaggerExample,
} from '../../syncnotes.constants.js';

export {
  SYNCNOTES_ALLOWED_EXTENSIONS,
  SYNCNOTES_ALLOWED_MEDIA_TYPES,
  SYNCNOTES_IMPORT_PURPOSES,
};

/** Request payload for registering an authorized material reference. */
export class ImportMaterialDto {
  @ApiProperty({
    example: SyncnotesSwaggerExample.DOCUMENT_ID,
    description:
      'Authorized document reference issued by the platform (not an arbitrary ' +
      'URL).',
  })
  documentId!: string;

  @ApiProperty({
    description:
      'UUID or external identifier of the owning user represented by the ' +
      'platform.',
    format: 'uuid',
  })
  ownerId!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.SUBJECT_ID,
    description: 'Identifier of the subject associated with the material.',
  })
  subjectId!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.PERIOD_ID,
    description:
      'Identifier of the academic period associated with the material.',
  })
  periodId!: string;

  @ApiPropertyOptional({
    description: 'Optional NRC (course offering code) associated with the material.',
  })
  nrc?: string;

  @ApiPropertyOptional({
    description: 'Optional teacher name associated with the material.',
  })
  teacherName?: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 4,
    description: 'Optional term cut (1 to 4) associated with the material.',
  })
  termCut?: number;

  @ApiPropertyOptional({
    description: 'Optional topic associated with the material.',
  })
  topic?: string;

  @ApiProperty({
    enum: SYNCNOTES_IMPORT_PURPOSES,
    example: SyncnotesSwaggerExample.PURPOSE_STUDY,
    description: 'Declared purpose for importing the material.',
  })
  purpose!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.FILE_NAME_PDF,
    description:
      'Referenced file name without paths or traversal. If it includes an ' +
      'extension, it must match mediaType and extension.',
  })
  fileName!: string;

  @ApiProperty({
    type: 'integer',
    minimum: MIN_IMPORT_FILE_SIZE_BYTES,
    example: SyncnotesSwaggerExample.FILE_SIZE_PDF,
    description:
      'Declared file size in bytes. Must meet the technical minimum (1024 ' +
      'bytes by default) and not exceed the configured maximum.',
  })
  fileSize!: number;

  @ApiPropertyOptional({
    enum: SYNCNOTES_ALLOWED_MEDIA_TYPES,
    example: MimeType.APPLICATION_PDF,
    description:
      'Declared MIME type (PDF or XLSX). At least mediaType or extension ' +
      'must be supplied and consistent with fileName.',
  })
  mediaType?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_ALLOWED_EXTENSIONS,
    example: SyncnotesSwaggerExample.EXT_PDF,
    description:
      'Declared extension (.pdf or .xlsx). Must be consistent with ' +
      'mediaType and fileName.',
  })
  extension?: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description:
      'Optional declared metadata (e.g. title, pageCount for PDF, ' +
      'sheetCount/sheetNames for XLSX, or integrity flags).',
    example: {
      title: SyncnotesSwaggerExample.TITLE_PDF,
      pageCount: SyncnotesSwaggerExample.PAGE_COUNT_PDF,
    },
  })
  metadata?: Record<string, unknown>;
}

/** HTTP 202 response payload returned when a material import is queued. */
export class ImportMaterialAcceptedDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identifier of the registered asynchronous operation.',
  })
  operationId!: string;

  @ApiProperty({
    enum: SYNCNOTES_QUEUED_OPERATION_STATUS,
    example: SYNCNOTES_QUEUED_OPERATION_STATUS[0],
    description: 'Initial status of the accepted operation.',
  })
  status!: 'queued';

  @ApiProperty({
    example: SyncnotesSwaggerExample.OPERATION_URL,
    description:
      'Relative path to poll the status and result of the operation.',
  })
  statusUrl!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Identifier of the registered private material.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'date-time',
    example: SyncnotesSwaggerExample.EXPIRES_AT,
    description: 'Operation status retention deadline in ISO 8601 format.',
  })
  expiresAt!: string;
}

/** Standard structured error response payload for SyncNotes endpoints. */
export class SyncnotesErrorDto {
  @ApiProperty({
    example: SyncnotesErrorCode.UNSUPPORTED_FORMAT,
    description:
      'Structured error code (e.g. FILE_TOO_LARGE, UNSUPPORTED_FORMAT, ' +
      'MEDIA_TYPE_EXTENSION_MISMATCH, INVALID_INPUT).',
  })
  code!: string;

  @ApiProperty({
    example: SyncnotesErrorMessage.UNSUPPORTED_PDF_XLSX,
    description: 'Human-readable description of the rejection reason.',
  })
  message!: string;
}
