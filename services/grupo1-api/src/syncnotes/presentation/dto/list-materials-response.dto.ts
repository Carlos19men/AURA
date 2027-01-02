import { ApiProperty } from '@nestjs/swagger';
import {
  SYNCNOTES_ACCESS_ROLES,
  SYNCNOTES_ACTIVE_MATERIAL_STATUS,
  SYNCNOTES_MATERIAL_SOURCE_TYPES,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
  SYNCNOTES_MATERIAL_VISIBILITIES,
  SyncnotesFieldBounds,
  SyncnotesSwaggerExample,
  type SyncnotesMaterialSourceType,
  type SyncnotesMaterialVersionStatus,
} from '../../syncnotes.constants.js';

/** Summary of a material source shown in listing cards. */
export class MaterialSourceSummaryDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identifier of the registered source.',
  })
  sourceId!: string;

  @ApiProperty({
    enum: SYNCNOTES_MATERIAL_SOURCE_TYPES,
    example: SYNCNOTES_MATERIAL_SOURCE_TYPES[1],
    description: 'Type of source registered for the material.',
  })
  sourceType!: SyncnotesMaterialSourceType;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.DOCUMENT_ID,
    description: 'Authorized document reference (documentId), or null.',
  })
  documentId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.FORMAT_PDF,
    description: 'Source format label (pdf or xlsx), or null.',
  })
  format!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.FILE_NAME_PDF,
    description: 'File name declared in source metadata, or null.',
  })
  fileName!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: SyncnotesSwaggerExample.FILE_SIZE_PDF,
    description: 'Declared file size in bytes, or null.',
  })
  fileSize!: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.PURPOSE_STUDY,
    description: 'Declared import purpose, or null.',
  })
  purpose!: string | null;
}

/** Card item representing one authorized material in a list response. */
export class MaterialListItemDto {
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
    description: 'Display name of the contributing owner, or null.',
  })
  contributorName!: string | null;

  @ApiProperty({
    type: Boolean,
    example: true,
    description: 'Whether the requesting student owns this material.',
  })
  ownedByMe!: boolean;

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
    type: String,
    nullable: true,
    required: false,
    description: 'Optional NRC (course offering code) associated with the material.',
  })
  nrc?: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    description: 'Optional teacher name associated with the material.',
  })
  teacherName?: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    required: false,
    description: 'Optional term cut (1 to 4) associated with the material.',
  })
  termCut?: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    description: 'Optional topic associated with the material.',
  })
  topic?: string | null;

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
    description:
      'Material status; the authorized listing exposes only ACTIVE items.',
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
    type: Number,
    nullable: true,
    example: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    description:
      'Number of the latest registered version, or null if none exists yet.',
  })
  version!: number | null;

  @ApiProperty({
    type: String,
    enum: SYNCNOTES_MATERIAL_VERSION_STATUSES,
    nullable: true,
    example: SYNCNOTES_MATERIAL_VERSION_STATUSES[1],
    description:
      'Status of the latest registered version, or null if none exists yet.',
  })
  versionStatus!: SyncnotesMaterialVersionStatus | null;

  @ApiProperty({
    example: SyncnotesSwaggerExample.MATERIAL_URL,
    description: 'Relative path of the material resource.',
  })
  url!: string;

  @ApiProperty({
    type: () => MaterialSourceSummaryDto,
    nullable: true,
    description: 'Summary of the primary source of the material, or null.',
  })
  source!: MaterialSourceSummaryDto | null;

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

/** Cursor-paginated response returned when listing authorized materials. */
export class ListMaterialsResponseDto {
  @ApiProperty({
    type: () => [MaterialListItemDto],
    description: 'Page of authorized material cards matching the filters.',
  })
  items!: MaterialListItemDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description:
      'Opaque cursor to fetch the next page, or null when no more rows exist.',
  })
  nextCursor!: string | null;

  @ApiProperty({
    type: Boolean,
    example: false,
    description: 'Whether additional authorized materials exist after this page.',
  })
  hasMore!: boolean;
}
