import { ApiProperty } from '@nestjs/swagger';
import {
  SYNCNOTES_ACCESS_ROLES,
  SYNCNOTES_ACTIVE_MATERIAL_STATUS,
  SYNCNOTES_MATERIAL_VISIBILITIES,
  SyncnotesFieldBounds,
  SyncnotesSwaggerExample,
} from '../../syncnotes.constants.js';
import {
  MaterialContentBlockDto,
  MaterialSourceDetailDto,
  MaterialVersionSummaryDto,
} from './material-content-parts.dto.js';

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
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.OWNER_DISPLAY_NAME,
    description: 'Display name of the contributing owner, or null.',
  })
  contributorName!: string | null;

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
