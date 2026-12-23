import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MimeType } from '../../../common/constants/http.constants.js';
import {
  SYNCNOTES_ACCESS_ROLES,
  SYNCNOTES_ACTIVE_MATERIAL_STATUS,
  SYNCNOTES_CONTENT_BLOCK_TYPES,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
  SYNCNOTES_MATERIAL_VISIBILITIES,
  SyncnotesFieldBounds,
  SyncnotesSwaggerExample,
  type SyncnotesContentBlockType,
  type SyncnotesMaterialVersionStatus,
} from '../../syncnotes.constants.js';
import { MaterialSourceSummaryDto } from './list-materials.dto.js';

export { SYNCNOTES_CONTENT_BLOCK_TYPES, type SyncnotesContentBlockType };

/** Query parameters accepted when retrieving a material detail card. */
export class MaterialDetailQueryDto {
  @ApiPropertyOptional({
    description:
      'UUID or external identifier of the requester when omitted from the ' +
      'x-owner-id header.',
  })
  ownerId?: string;
}

/** Query parameters accepted when retrieving structured material content. */
export class MaterialContentQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Optional. UUID of a specific version belonging to the authorized ' +
      'material. Mutually exclusive with versionNumber.',
  })
  versionId?: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    example: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    description:
      'Optional. Positive integer version number. When omitted together with ' +
      'versionId, the latest READY version is served.',
  })
  versionNumber?: number | string;

  @ApiPropertyOptional({
    description:
      'UUID or external identifier of the requester when omitted from the ' +
      'x-owner-id header.',
  })
  ownerId?: string;
}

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

/** Authorized material detail payload with versions and traceable sources. */
export class MaterialDetailResponseDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Unique identifier of the study material.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'UUID of the material owner.',
  })
  ownerId!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.OWNER_EXTERNAL_ID,
    description: 'External identifier of the material owner.',
  })
  ownerExternalId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.OWNER_DISPLAY_NAME,
    description: 'Visible display name of the owner if present, or null.',
  })
  ownerDisplayName!: string | null;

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

  @ApiProperty({
    example: SyncnotesSwaggerExample.TITLE_PDF,
    description: 'Title of the study material.',
  })
  title!: string;

  @ApiProperty({
    enum: SYNCNOTES_MATERIAL_VISIBILITIES,
    example: SYNCNOTES_MATERIAL_VISIBILITIES[0],
    description: 'Persisted visibility of the material (PRIVATE by default).',
  })
  visibility!: 'PRIVATE' | 'SHARED';

  @ApiProperty({
    enum: SYNCNOTES_ACTIVE_MATERIAL_STATUS,
    example: SYNCNOTES_ACTIVE_MATERIAL_STATUS[0],
    description: 'Material status; only ACTIVE materials are readable.',
  })
  status!: 'ACTIVE';

  @ApiProperty({
    enum: SYNCNOTES_ACCESS_ROLES,
    example: SYNCNOTES_ACCESS_ROLES[0],
    description:
      'Effective requester access role on this material (OWNER or VIEWER).',
  })
  accessRole!: 'OWNER' | 'VIEWER';

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: null,
    description: 'Retention deadline of the material if set, or null.',
  })
  retentionUntil!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 2,
    description:
      'Current version number (latest READY or latest registered), or null.',
  })
  version!: number | null;

  @ApiProperty({
    type: String,
    enum: SYNCNOTES_MATERIAL_VERSION_STATUSES,
    nullable: true,
    example: SYNCNOTES_MATERIAL_VERSION_STATUSES[1],
    description: 'Status of the current version, or null.',
  })
  versionStatus!: SyncnotesMaterialVersionStatus | null;

  @ApiProperty({
    type: () => MaterialVersionSummaryDto,
    nullable: true,
    description:
      'Summary of the current version (latest READY or latest registered).',
  })
  currentVersion!: MaterialVersionSummaryDto | null;

  @ApiProperty({
    type: () => [MaterialVersionSummaryDto],
    description: 'All registered versions ordered from newest to oldest.',
  })
  availableVersions!: MaterialVersionSummaryDto[];

  @ApiProperty({
    type: () => MaterialSourceDetailDto,
    nullable: true,
    description: 'Primary source registered for the material, or null.',
  })
  source!: MaterialSourceDetailDto | null;

  @ApiProperty({
    type: () => [MaterialSourceDetailDto],
    description: 'Complete list of traceable sources linked to the material.',
  })
  sources!: MaterialSourceDetailDto[];

  @ApiProperty({
    example: SyncnotesSwaggerExample.MATERIAL_URL,
    description: 'Relative protected path of the material detail card.',
  })
  url!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.CONTENT_URL,
    description: 'Relative protected path of the material content.',
  })
  contentUrl!: string;

  @ApiProperty({
    format: 'date-time',
    example: SyncnotesSwaggerExample.CREATED_AT,
    description: 'Material creation timestamp in ISO 8601 format.',
  })
  createdAt!: string;

  @ApiProperty({
    format: 'date-time',
    example: SyncnotesSwaggerExample.UPDATED_AT,
    description: 'Last material update timestamp in ISO 8601 format.',
  })
  updatedAt!: string;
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

/** Structured material content response with ordered blocks and locators. */
export class MaterialContentResponseDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Unique identifier of the study material.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'UUID of the material owner.',
  })
  ownerId!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.OWNER_EXTERNAL_ID,
    description: 'External identifier of the material owner.',
  })
  ownerExternalId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.OWNER_DISPLAY_NAME,
    description: 'Visible display name of the owner if present, or null.',
  })
  ownerDisplayName!: string | null;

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

  @ApiProperty({
    example: SyncnotesSwaggerExample.TITLE_PDF,
    description: 'Title of the study material.',
  })
  title!: string;

  @ApiProperty({
    enum: SYNCNOTES_MATERIAL_VISIBILITIES,
    example: SYNCNOTES_MATERIAL_VISIBILITIES[0],
    description: 'Persisted visibility of the material (PRIVATE by default).',
  })
  visibility!: 'PRIVATE' | 'SHARED';

  @ApiProperty({
    enum: SYNCNOTES_ACTIVE_MATERIAL_STATUS,
    example: SYNCNOTES_ACTIVE_MATERIAL_STATUS[0],
    description: 'Material status; only ACTIVE materials expose content.',
  })
  status!: 'ACTIVE';

  @ApiProperty({
    enum: SYNCNOTES_ACCESS_ROLES,
    example: SYNCNOTES_ACCESS_ROLES[0],
    description:
      'Effective requester access role on this material (OWNER or VIEWER).',
  })
  accessRole!: 'OWNER' | 'VIEWER';

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: null,
    description: 'Retention deadline of the material if set, or null.',
  })
  retentionUntil!: string | null;

  @ApiProperty({
    example: SyncnotesSwaggerExample.MATERIAL_URL,
    description: 'Relative protected path of the material detail card.',
  })
  url!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.CONTENT_URL,
    description: 'Relative protected path of the material content.',
  })
  contentUrl!: string;

  @ApiProperty({
    type: () => MaterialVersionSummaryDto,
    description: 'Exact version whose blocks are returned in this response.',
  })
  version!: MaterialVersionSummaryDto;

  @ApiProperty({
    type: () => MaterialVersionSummaryDto,
    nullable: true,
    description:
      'Summary of the current version (latest READY or latest registered).',
  })
  currentVersion!: MaterialVersionSummaryDto | null;

  @ApiProperty({
    type: () => [MaterialVersionSummaryDto],
    description: 'All registered versions ordered from newest to oldest.',
  })
  availableVersions!: MaterialVersionSummaryDto[];

  @ApiProperty({
    type: () => MaterialSourceDetailDto,
    nullable: true,
    description: 'Primary traceable source of the material, or null.',
  })
  source!: MaterialSourceDetailDto | null;

  @ApiProperty({
    type: () => [MaterialSourceDetailDto],
    description: 'Complete list of traceable sources linked to the material.',
  })
  sources!: MaterialSourceDetailDto[];

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_BLOCK_COUNT,
    example: 2,
    description: 'Total number of blocks included in this version.',
  })
  blockCount!: number;

  @ApiProperty({
    type: () => [MaterialContentBlockDto],
    description:
      'Blocks ordered by ascending ordinal with locators and traceability.',
  })
  blocks!: MaterialContentBlockDto[];

  @ApiProperty({
    format: 'date-time',
    example: SyncnotesSwaggerExample.CREATED_AT,
    description: 'Material creation timestamp in ISO 8601 format.',
  })
  createdAt!: string;

  @ApiProperty({
    format: 'date-time',
    example: SyncnotesSwaggerExample.UPDATED_AT,
    description: 'Last material update timestamp in ISO 8601 format.',
  })
  updatedAt!: string;
}
