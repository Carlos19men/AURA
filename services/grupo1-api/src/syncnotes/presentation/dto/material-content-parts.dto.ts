import { ApiProperty } from '@nestjs/swagger';
import { MimeType } from '../../../common/constants/http.constants.js';
import {
  SYNCNOTES_CONTENT_BLOCK_TYPES,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
  SyncnotesFieldBounds,
  SyncnotesSwaggerExample,
  type SyncnotesContentBlockType,
  type SyncnotesMaterialVersionStatus,
} from '../../syncnotes.constants.js';
import { MaterialSourceSummaryDto } from './list-materials.dto.js';

/** Detailed source metadata attached to material detail/content responses. */
export class MaterialSourceDetailDto extends MaterialSourceSummaryDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: MimeType.APPLICATION_PDF,
    description: 'MIME type declared in source metadata, or null.',
  })
  mediaType!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.EXT_PDF,
    description: 'File extension declared in source metadata, or null.',
  })
  extension!: string | null;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    example: {
      title: SyncnotesSwaggerExample.TITLE_PDF,
      pageCount: SyncnotesSwaggerExample.PAGE_COUNT_PDF,
    },
    description: 'Additional metadata declared when registering the source.',
  })
  declaredMetadata!: Record<string, unknown> | null;

  @ApiProperty({
    format: 'date-time',
    example: SyncnotesSwaggerExample.CREATED_AT,
    description: 'Source registration timestamp in ISO 8601 format.',
  })
  createdAt!: string;
}

/** Summary of a persisted material version. */
export class MaterialVersionSummaryDto {
  @ApiProperty({
    format: 'uuid',
    description: 'UUID identifier of the material version.',
  })
  versionId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'UUID identifier of the owning material.',
  })
  materialId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    example: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    description: 'Sequential version number of the material.',
  })
  versionNumber!: number;

  @ApiProperty({
    enum: SYNCNOTES_MATERIAL_VERSION_STATUSES,
    example: SYNCNOTES_MATERIAL_VERSION_STATUSES[1],
    description: 'Persisted version status (processing, ready, or failed).',
  })
  status!: SyncnotesMaterialVersionStatus;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.CHECKSUM_V1,
    description: 'Deterministic version checksum if present, or null.',
  })
  checksum!: string | null;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_BLOCK_COUNT,
    example: 4,
    description: 'Number of content blocks persisted in this version.',
  })
  blockCount!: number;

  @ApiProperty({
    example: SyncnotesSwaggerExample.CONTENT_URL_V1,
    description: 'Relative protected path to read blocks for this version.',
  })
  contentUrl!: string;

  @ApiProperty({
    format: 'date-time',
    example: SyncnotesSwaggerExample.VERSION_CREATED_AT,
    description: 'Version creation timestamp in ISO 8601 format.',
  })
  createdAt!: string;
}

/** Single structured content block belonging to a material version. */
export class MaterialContentBlockDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Unique identifier of the persisted content block.',
  })
  blockId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Identifier of the owning material.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Identifier of the owning version.',
  })
  versionId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    example: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    description: 'Version number containing this block.',
  })
  versionNumber!: number;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_ORDINAL,
    example: SyncnotesFieldBounds.MIN_ORDINAL,
    description: 'Deterministic sequential order of the block in the version.',
  })
  ordinal!: number;

  @ApiProperty({
    enum: SYNCNOTES_CONTENT_BLOCK_TYPES,
    example: SYNCNOTES_CONTENT_BLOCK_TYPES[0],
    description:
      'Persisted structured block type (TEXT, CODE, FORMULA, or TABLE).',
  })
  blockType!: SyncnotesContentBlockType;

  @ApiProperty({
    example: SyncnotesSwaggerExample.KIND_PARAGRAPH,
    description:
      'Semantic block subtype preserved from extraction or normalization.',
  })
  kind!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.EXCERPT_SAMPLE,
    description:
      'Full block text preserving code indentation and formula notation.',
  })
  text!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.LANGUAGE_ES,
    description: 'Natural or programming language associated with the block.',
  })
  language!: string | null;

  @ApiProperty({
    type: 'integer',
    nullable: true,
    minimum: SyncnotesFieldBounds.MIN_HEADING_LEVEL,
    maximum: SyncnotesFieldBounds.MAX_HEADING_LEVEL,
    example: null,
    description: 'Heading level (1-6) when the block is a heading, or null.',
  })
  level!: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.LOCATOR_PDF,
    description: 'Canonical readable locator derived from sourceLocator.',
  })
  locator!: string | null;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    example: {
      normalized: true,
      schemaVersion: 1,
      format: SyncnotesSwaggerExample.FORMAT_PDF,
      page: 1,
      pageCount: 4,
      blockIndexOnPage: 1,
      localizer: SyncnotesSwaggerExample.LOCATOR_PDF,
      locator: SyncnotesSwaggerExample.LOCATOR_READABLE,
      documentId: SyncnotesSwaggerExample.DOCUMENT_ID,
    },
    description:
      'Persisted JSONB sourceLocator preserving location and provenance data.',
  })
  sourceLocator!: Record<string, unknown> | string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Identifier of the primary source linked to the material.',
  })
  sourceId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.DOCUMENT_ID,
    description: 'documentId reference preserved from locator or source.',
  })
  documentId!: string | null;

  @ApiProperty({
    format: 'date-time',
    example: SyncnotesSwaggerExample.VERSION_CREATED_AT,
    description: 'Block creation timestamp in ISO 8601 format.',
  })
  createdAt!: string;
}
