import { ApiProperty } from '@nestjs/swagger';

/** Request body for granting VIEWER permission on a study material. */
export class GrantMaterialPermissionDto {
  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    description: 'Display name of the material owner.',
  })
  ownerName?: string | null;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    description: 'Display name of the grantee classmate.',
  })
  granteeName?: string | null;
}

/** Single viewer permission entry returned for a study material. */
export class MaterialPermissionItemDto {
  @ApiProperty({
    type: String,
    description: 'External identifier of the grantee user.',
  })
  granteeId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Display name of the grantee user, or null.',
  })
  granteeName!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'ISO 8601 timestamp when access was granted.',
  })
  grantedAt!: string;
}

/** Response payload listing classmates with VIEWER access to a material. */
export class ListMaterialPermissionsResponseDto {
  @ApiProperty({
    type: () => [MaterialPermissionItemDto],
    description: 'List of users granted VIEWER access to the material.',
  })
  items!: MaterialPermissionItemDto[];
}
