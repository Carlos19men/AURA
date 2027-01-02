import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  MimeType,
  ProblemDefaults,
  ResponseCompleteness,
} from '../../../common/constants/http.constants.js';
import {
  ScheduleImportPurpose,
  ScheduleOperationResponseStatus,
} from '../../domain/syncacademia.enums.js';
import {
  ErrorCode,
  LOCAL_STORAGE_DOUBLE_WARNING,
  MAX_IDENTIFIER_LENGTH,
  MAX_PURPOSE_LENGTH,
  MIN_IDENTIFIER_LENGTH,
  SAFE_DOCUMENT_ID_PATTERN_SOURCE,
  SCANNED_PDF_OCR_WARNING,
  SCHEDULE_OPERATION_RESPONSE_STATUSES,
  SYNCACADEMIA_ALLOWED_SCHEDULE_FORMATS,
  SYNCACADEMIA_SCHEDULE_IMPORT_PURPOSES,
  SyncacademiaErrorDetail,
  SyncacademiaSwaggerExample,
  SyncacademiaSwaggerText,
  UNVERIFIED_SOURCE_WARNING,
  ValidationMessage,
} from '../../syncacademia.constants.js';
import { IsSafeDocumentReference } from '../validators/is-safe-document-reference.validator.js';

/**
 * Request DTO for submitting a PDF schedule import using an authorized
 * documentId. Excludes studentId and arbitrary URLs; actor identity is
 * resolved exclusively from the authenticated request context.
 */
export class ImportScheduleRequestDto {
  @ApiProperty({
    example: SyncacademiaSwaggerExample.DOCUMENT_ID,
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    pattern: SAFE_DOCUMENT_ID_PATTERN_SOURCE,
    description: SyncacademiaSwaggerText.DOCUMENT_ID_DESCRIPTION,
  })
  @IsString({ message: ValidationMessage.DOCUMENT_ID_MUST_BE_STRING })
  @IsNotEmpty({ message: ValidationMessage.DOCUMENT_ID_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ValidationMessage.DOCUMENT_ID_MAX_LENGTH,
  })
  @IsSafeDocumentReference({
    message: ValidationMessage.UNSAFE_DOCUMENT_REFERENCE,
  })
  documentId!: string;

  @ApiProperty({
    example: SyncacademiaSwaggerExample.PERIOD_ID,
    minLength: MIN_IDENTIFIER_LENGTH,
    maxLength: MAX_IDENTIFIER_LENGTH,
    description: SyncacademiaSwaggerText.PERIOD_ID_DESCRIPTION,
  })
  @IsString({ message: ValidationMessage.PERIOD_ID_MUST_BE_STRING })
  @IsNotEmpty({ message: ValidationMessage.PERIOD_ID_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ValidationMessage.PERIOD_ID_MAX_LENGTH,
  })
  periodId!: string;

  @ApiProperty({
    enum: SYNCACADEMIA_SCHEDULE_IMPORT_PURPOSES,
    example: ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
    description: SyncacademiaSwaggerText.PURPOSE_DESCRIPTION,
  })
  @IsString({ message: ValidationMessage.PURPOSE_MUST_BE_STRING })
  @IsNotEmpty({ message: ValidationMessage.PURPOSE_REQUIRED })
  @MaxLength(MAX_PURPOSE_LENGTH, {
    message: ValidationMessage.PURPOSE_MAX_LENGTH,
  })
  purpose!: string;

  @ApiProperty({
    enum: SYNCACADEMIA_ALLOWED_SCHEDULE_FORMATS,
    example: MimeType.APPLICATION_PDF,
    description: SyncacademiaSwaggerText.DECLARED_FORMAT_DESCRIPTION,
  })
  @IsString({ message: ValidationMessage.DECLARED_FORMAT_MUST_BE_STRING })
  @IsNotEmpty({ message: ValidationMessage.DECLARED_FORMAT_REQUIRED })
  @MaxLength(MAX_IDENTIFIER_LENGTH, {
    message: ValidationMessage.DECLARED_FORMAT_MAX_LENGTH,
  })
  declaredFormat!: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    example: {
      originalFileName: SyncacademiaSwaggerExample.METADATA_FILE_NAME,
    },
    description: SyncacademiaSwaggerText.METADATA_DESCRIPTION,
  })
  @IsOptional()
  @IsObject({ message: ValidationMessage.METADATA_MUST_BE_OBJECT })
  metadata?: Record<string, unknown>;
}

/** Data payload returned when a schedule import operation is accepted. */
export class ScheduleImportAcceptedDataDto {
  @ApiProperty({
    example: SyncacademiaSwaggerExample.OPERATION_ID,
    description: SyncacademiaSwaggerText.OPERATION_ID_DESCRIPTION,
  })
  operationId!: string;

  @ApiProperty({
    enum: SCHEDULE_OPERATION_RESPONSE_STATUSES,
    example: ScheduleOperationResponseStatus.QUEUED,
    description: SyncacademiaSwaggerText.OPERATION_STATUS_DESCRIPTION,
  })
  status!: ScheduleOperationResponseStatus;

  @ApiProperty({
    example: SyncacademiaSwaggerExample.STATUS_URL,
    description: SyncacademiaSwaggerText.STATUS_URL_DESCRIPTION,
  })
  statusUrl!: string;
}

/** Standard metadata envelope accompanying SyncAcademia responses. */
export class SyncacademiaResponseMetaDto {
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
    example: [
      LOCAL_STORAGE_DOUBLE_WARNING,
      UNVERIFIED_SOURCE_WARNING,
      SCANNED_PDF_OCR_WARNING,
    ],
  })
  warnings!: string[];

  @ApiProperty({
    type: [String],
    example: [],
  })
  missingFields!: string[];
}

/** Accepted `{ data, meta }` envelope for schedule import registration. */
export class ScheduleImportAcceptedEnvelopeDto {
  @ApiProperty({ type: ScheduleImportAcceptedDataDto })
  data!: ScheduleImportAcceptedDataDto;

  @ApiProperty({ type: SyncacademiaResponseMetaDto })
  meta!: SyncacademiaResponseMetaDto;
}

/** RFC 7807 Problem Details DTO published in SyncAcademia OpenAPI schemas. */
export class SyncacademiaProblemDto {
  @ApiProperty({ example: ProblemDefaults.TYPE })
  type!: string;

  @ApiProperty({ example: ErrorCode.BAD_REQUEST })
  title!: string;

  @ApiProperty({ example: SyncacademiaSwaggerExample.BAD_REQUEST_STATUS })
  status!: number;

  @ApiProperty({ example: SyncacademiaErrorDetail.UNSAFE_DOCUMENT_REFERENCE })
  detail!: string;

  @ApiProperty({ example: SyncacademiaSwaggerExample.PROBLEM_INSTANCE })
  instance!: string;

  @ApiProperty({ example: ErrorCode.BAD_REQUEST })
  code!: string;

  @ApiProperty({ example: SyncacademiaSwaggerExample.REQUEST_ID })
  requestId!: string;

  @ApiProperty({ example: false })
  retryable!: boolean;
}
