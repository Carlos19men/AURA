import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import {
  ALLOWED_DOCUMENT_PURPOSES,
  AllowedDocumentExtension,
  AllowedDocumentMediaType,
  DEFAULT_DOCUMENT_LIST_LIMIT,
  DEFAULT_DOCUMENT_PURPOSE,
  DocumentStatus,
  MAX_DOCUMENT_LIST_LIMIT,
  MIN_DOCUMENT_LIST_LIMIT,
} from '../../documents.constants.js';

/** Validated text fields accompanying the multipart file upload body. */
export class UploadDocumentBodyDto {
  @ApiPropertyOptional({
    description: 'Optional platform purpose associated with the uploaded private document.',
    enum: [...ALLOWED_DOCUMENT_PURPOSES],
    default: DEFAULT_DOCUMENT_PURPOSE,
    example: DEFAULT_DOCUMENT_PURPOSE,
  })
  @IsOptional()
  @IsString()
  purpose?: string;
}

/** Multipart/form-data OpenAPI schema for uploading a private PDF or XLSX document. */
export class UploadDocumentMultipartDto extends UploadDocumentBodyDto {
  @ApiProperty({
    description: 'Private PDF (.pdf) or Excel (.xlsx) file to upload.',
    type: 'string',
    format: 'binary',
  })
  file!: string;
}

/** Sanitized metadata representation of a private platform stored document. */
export class StoredDocumentDto {
  @ApiProperty({
    description: 'Server-generated opaque UUID identifying the stored document.',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  documentId!: string;

  @ApiProperty({
    description: 'Validated original file name supplied on upload.',
    example: 'horario-2026-1.pdf',
  })
  fileName!: string;

  @ApiProperty({
    description: 'Validated MIME media type of the stored document.',
    enum: Object.values(AllowedDocumentMediaType),
    example: AllowedDocumentMediaType.PDF,
  })
  mediaType!: string;

  @ApiProperty({
    description: 'Validated lowercase file extension.',
    enum: Object.values(AllowedDocumentExtension),
    example: AllowedDocumentExtension.PDF,
  })
  extension!: string;

  @ApiProperty({
    description: 'Exact binary size in bytes.',
    type: 'integer',
    minimum: 1,
    example: 18432,
  })
  sizeBytes!: number;

  @ApiProperty({
    description: 'Hexadecimal SHA-256 digest of the stored binary content.',
    example: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  })
  checksumSha256!: string;

  @ApiProperty({
    description: 'Validated platform purpose associated with the document.',
    enum: [...ALLOWED_DOCUMENT_PURPOSES],
    example: DEFAULT_DOCUMENT_PURPOSE,
  })
  purpose!: string;

  @ApiProperty({
    description: 'ISO-8601 timestamp when the document was uploaded.',
    type: String,
    format: 'date-time',
    example: '2026-12-28T16:00:00.000Z',
  })
  createdAt!: Date;

  @ApiProperty({
    description: 'ISO-8601 timestamp after which the document expires and is no longer served.',
    type: String,
    format: 'date-time',
    example: '2027-01-27T16:00:00.000Z',
  })
  expiresAt!: Date;
}

/** Query parameters for cursor-paginated listing of the user's private documents. */
export class ListDocumentsQueryDto {
  @ApiPropertyOptional({
    description: 'Maximum number of documents to return in this page.',
    type: 'integer',
    minimum: MIN_DOCUMENT_LIST_LIMIT,
    maximum: MAX_DOCUMENT_LIST_LIMIT,
    default: DEFAULT_DOCUMENT_LIST_LIMIT,
    example: DEFAULT_DOCUMENT_LIST_LIMIT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(MIN_DOCUMENT_LIST_LIMIT)
  @Max(MAX_DOCUMENT_LIST_LIMIT)
  limit?: number;

  @ApiPropertyOptional({
    description: 'Opaque pagination cursor returned by the previous page.',
    example: 'eyJpZCI6IjU1MGU4NDAwLWUyOWItNDFkNC1hNzE2LTQ0NjY1NTQ0MDAwMCIsImNyZWF0ZWRBdCI6IjIwMjYtMTItMjhUMTY6MDA6MDAuMDAwWiJ9',
  })
  @IsOptional()
  @IsString()
  cursor?: string;
}

/** List item metadata returned by the cursor-paginated private documents endpoint. */
export class DocumentListItemDto extends StoredDocumentDto {
  @ApiProperty({
    description: 'Current lifecycle status of the private document.',
    enum: Object.values(DocumentStatus),
    example: DocumentStatus.AVAILABLE,
  })
  status!: DocumentStatus;
}

/** Cursor-paginated list response containing the user's active private documents. */
export class DocumentListResponseDto {
  @ApiProperty({
    description: 'Active private documents owned by the authenticated user.',
    type: [DocumentListItemDto],
  })
  items!: DocumentListItemDto[];

  @ApiProperty({
    description: 'Opaque cursor for fetching the next page, or null when no more items exist.',
    type: String,
    nullable: true,
    example: null,
  })
  nextCursor!: string | null;
}

/** Standardized error response payload returned by private document endpoints. */
export class DocumentErrorResponseDto {
  @ApiProperty({
    description: 'Stable machine-readable error code.',
    example: 'DOCUMENT_UNSUPPORTED_MEDIA_TYPE',
  })
  code!: string;

  @ApiProperty({
    description: 'Human-readable error explanation.',
    example: 'Only PDF (.pdf) and Excel (.xlsx) documents are supported.',
  })
  message!: string;

  @ApiPropertyOptional({
    description: 'Optional sanitized structured error details.',
    type: 'object',
    additionalProperties: true,
    example: { maxBytes: 20971520 },
  })
  details?: Record<string, unknown>;
}
