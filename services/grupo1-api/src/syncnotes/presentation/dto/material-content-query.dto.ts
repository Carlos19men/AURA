import { ApiPropertyOptional } from '@nestjs/swagger';
import { SyncnotesFieldBounds } from '../../syncnotes.constants.js';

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
