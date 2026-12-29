import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import {
  ALLOWED_DOCUMENT_PURPOSES,
  AllowedDocumentExtension,
  AllowedDocumentMediaType,
  DEFAULT_DOCUMENT_PURPOSE,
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
