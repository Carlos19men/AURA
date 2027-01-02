import { ApiProperty } from '@nestjs/swagger';
import {
  SYNCNOTES_ACCESS_ROLES,
  SYNCNOTES_ACTIVE_MATERIAL_STATUS,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
  SYNCNOTES_MATERIAL_VISIBILITIES,
  SyncnotesSwaggerExample,
  type SyncnotesMaterialVersionStatus,
} from '../../syncnotes.constants.js';
import {
  MaterialSourceDetailDto,
  MaterialVersionSummaryDto,
} from './material-content-parts.dto.js';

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
