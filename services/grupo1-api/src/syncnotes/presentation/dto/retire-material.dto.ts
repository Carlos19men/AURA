import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  SYNCNOTES_MATERIAL_STATUSES,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS,
  SYNCNOTES_REVOKED_MATERIAL_STATE,
  SYNCNOTES_REVOKED_MATERIAL_STATUS,
  SyncnotesFieldBounds,
  SyncnotesSwaggerExample,
  type SyncnotesMaterialStatus,
} from '../../syncnotes.constants.js';

export {
  SYNCNOTES_MATERIAL_STATUSES,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS,
  type SyncnotesMaterialStatus,
};

/** Query parameters required to logically retire a study material. */
export class RetireMaterialQueryDto {
  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    example: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    description:
      'Expected material version for optimistic concurrency (>= 1). Mismatch ' +
      'returns HTTP 409 VERSION_CONFLICT.',
  })
  expectedVersion!: number | string;

  @ApiPropertyOptional({
    type: Boolean,
    example: true,
    description:
      'Optional. Explicit confirmation flag; if supplied it must be true ' +
      '(false returns HTTP 422 CONFIRMATION_REQUIRED).',
  })
  confirm?: boolean | string;

  @ApiPropertyOptional({
    description:
      'UUID or external identifier of the owning user when omitted from the ' +
      'x-owner-id header.',
  })
  ownerId?: string;
}

/** Explicit purge policy reported after logical material retirement. */
export class MaterialPurgePolicyDto {
  @ApiProperty({
    enum: [SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE],
    example: SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE,
    description:
      'Effective mode applied by this endpoint: logical retirement only.',
  })
  mode!: typeof SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE;

  @ApiProperty({
    enum: [SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS],
    example: SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS,
    description:
      'Physical purge status: not performed and pending custody policy.',
  })
  status!: typeof SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS;

  @ApiProperty({
    example: false,
    description:
      'Explicitly indicates that this endpoint performs no physical purge.',
  })
  physicalPurgePerformed!: false;

  @ApiProperty({
    example: false,
    description:
      'Explicitly indicates that external original files are not deleted.',
  })
  externalOriginalsDeleted!: false;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: null,
    description:
      'Previously recorded retentionUntil timestamp on StudyMaterial, or null.',
  })
  retentionUntil!: string | null;

  @ApiProperty({
    example: SyncnotesSwaggerExample.PURGE_POLICY_SUMMARY,
    description: 'Explicit auditable statement of the applied purge policy.',
  })
  summary!: string;
}

/** Summary of resources blocked immediately by logical retirement. */
export class MaterialRetirementAffectedResourcesDto {
  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_BLOCK_COUNT,
    example: 2,
    description: 'Number of persisted versions blocked after revocation.',
  })
  versionsBlocked!: number;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_BLOCK_COUNT,
    example: 12,
    description: 'Number of ContentBlock entries blocked for reading/citations.',
  })
  contentBlocksBlocked!: number;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_BLOCK_COUNT,
    example: 1,
    description: 'Number of active VIEWER permissions immediately blocked.',
  })
  viewerPermissionsBlocked!: number;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_BLOCK_COUNT,
    example: 2,
    description: 'Number of associated operations blocked by REVOKED status.',
  })
  operationsBlocked!: number;

  @ApiProperty({
    type: [String],
    example: [SyncnotesSwaggerExample.DOCUMENT_ID],
    description:
      'External documentId references retained for traceability without ' +
      'deleting external originals.',
  })
  externalSourceDocumentIds!: string[];

  @ApiProperty({
    example: SyncnotesSwaggerExample.DERIVED_PRODUCTS_NOTE,
    description:
      'Explicit note on the effect of retirement on derived study products.',
  })
  derivedProductsNote!: string;
}

/** Response payload returned after logical retirement of a study material. */
export class RetireMaterialResponseDto {
  @ApiProperty({
    format: 'uuid',
    description: 'UUID identifier of the logically retired material.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'UUID of the authorized owner of the material.',
  })
  ownerId!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.OWNER_EXTERNAL_ID,
    description: 'External identifier of the material owner.',
  })
  ownerExternalId!: string;

  @ApiProperty({
    enum: SYNCNOTES_REVOKED_MATERIAL_STATUS,
    example: SYNCNOTES_REVOKED_MATERIAL_STATUS[0],
    description: 'Persisted Prisma material status (REVOKED).',
  })
  status!: 'REVOKED';

  @ApiProperty({
    enum: SYNCNOTES_REVOKED_MATERIAL_STATE,
    example: SYNCNOTES_REVOKED_MATERIAL_STATE[0],
    description: 'Logical state aligned with OpenAPI Withdrawn contract.',
  })
  state!: 'revoked';

  @ApiProperty({
    enum: SYNCNOTES_MATERIAL_STATUSES,
    example: SYNCNOTES_MATERIAL_STATUSES[0],
    description: 'Persisted status prior to processing this request.',
  })
  previousStatus!: SyncnotesMaterialStatus;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    example: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    description: 'Version number verified against expectedVersion.',
  })
  version!: number;

  @ApiProperty({
    example: false,
    description:
      'True when the material was already REVOKED prior to this request.',
  })
  alreadyRevoked!: boolean;

  @ApiProperty({
    example: false,
    description:
      'True when this request is an authorized idempotent replay.',
  })
  idempotentReplay!: boolean;

  @ApiProperty({
    example: SyncnotesSwaggerExample.CONFIRMATION_ID,
    description:
      'Explicit confirmation reference received in X-Confirmation-Id.',
  })
  confirmationId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.IDEMPOTENCY_KEY_RETIRE,
    description: 'Idempotency-Key received in the request, or null.',
  })
  idempotencyKey!: string | null;

  @ApiProperty({
    format: 'date-time',
    example: SyncnotesSwaggerExample.RETIRED_AT,
    description: 'Effective ISO 8601 timestamp of the REVOKED state.',
  })
  retiredAt!: string;

  @ApiProperty({
    type: MaterialRetirementAffectedResourcesDto,
    description:
      'Summary of immediately blocked internal resources and external refs.',
  })
  affectedResources!: MaterialRetirementAffectedResourcesDto;

  @ApiProperty({
    type: MaterialPurgePolicyDto,
    description:
      'Declared purge policy: logical retirement only, no physical purge.',
  })
  purgePolicy!: MaterialPurgePolicyDto;
}
