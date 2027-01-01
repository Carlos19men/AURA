import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AudienceType, MaterialStatus, PermissionRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { SyncnotesErrorCode } from '../syncnotes.constants.js';
import type { MaterialPermissionsRepository } from '../infrastructure/persistence/material-permissions.repository.js';
import type { MaterialAccessService } from './material-access.service.js';
import { MaterialPermissionsService } from './material-permissions.service.js';

const MATERIAL_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_UUID = '22222222-2222-4222-8222-222222222222';
const GRANTEE_UUID = '33333333-3333-4333-8333-333333333333';
const OWNER_EXTERNAL_ID = 'user-owner-1';
const GRANTEE_EXTERNAL_ID = 'user-classmate-2';
const GRANTED_AT = new Date('2026-12-31T20:00:00.000Z');

function createFixture() {
  const repository = {
    findMaterialForPermission: vi.fn().mockResolvedValue({
      id: MATERIAL_ID,
      ownerId: OWNER_UUID,
      status: MaterialStatus.ACTIVE,
    }),
    findOwnerByExternalId: vi.fn().mockResolvedValue({
      id: GRANTEE_UUID,
      externalId: GRANTEE_EXTERNAL_ID,
      displayName: 'Maria Perez',
    }),
    updateOwnerDisplayName: vi.fn().mockResolvedValue({}),
    upsertGranteeOwner: vi.fn().mockResolvedValue({
      id: GRANTEE_UUID,
      externalId: GRANTEE_EXTERNAL_ID,
      displayName: 'Maria Perez',
    }),
    upsertViewerPermission: vi.fn().mockResolvedValue({
      id: 'perm-1',
      materialId: MATERIAL_ID,
      granteeId: GRANTEE_UUID,
      audience: AudienceType.USER,
      role: PermissionRole.VIEWER,
      createdAt: GRANTED_AT,
    }),
    deleteViewerPermission: vi.fn().mockResolvedValue({ count: 1 }),
    findPermissionsByMaterial: vi.fn().mockResolvedValue([
      {
        createdAt: GRANTED_AT,
        grantee: {
          externalId: GRANTEE_EXTERNAL_ID,
          displayName: 'Maria Perez',
        },
      },
    ]),
  } as unknown as MaterialPermissionsRepository;

  const access = {
    resolveActor: vi.fn().mockResolvedValue({
      ownerId: OWNER_UUID,
      externalId: OWNER_EXTERNAL_ID,
      displayName: 'Ana Gomez',
      scopes: ['syncnotes:read', 'syncnotes:write'],
    }),
  } as unknown as MaterialAccessService;

  const service = new MaterialPermissionsService(repository, access);
  return { service, repository, access };
}

describe('MaterialPermissionsService', () => {
  it('should grant viewer access and store names when owner shares', async () => {
    const { service, repository } = createFixture();

    const result = await service.grantPermission(
      MATERIAL_ID,
      GRANTEE_EXTERNAL_ID,
      {
        ownerName: 'Ana Gomez',
        granteeName: 'Maria Perez',
      },
      { headerActorId: OWNER_EXTERNAL_ID },
    );

    expect(repository.updateOwnerDisplayName).toHaveBeenCalledWith(
      OWNER_UUID,
      'Ana Gomez',
    );
    expect(repository.upsertGranteeOwner).toHaveBeenCalledWith(
      GRANTEE_EXTERNAL_ID,
      'Maria Perez',
    );
    expect(repository.upsertViewerPermission).toHaveBeenCalledWith(
      MATERIAL_ID,
      GRANTEE_UUID,
    );
    expect(result).toEqual({
      granteeId: GRANTEE_EXTERNAL_ID,
      granteeName: 'Maria Perez',
      grantedAt: GRANTED_AT.toISOString(),
    });
  });

  it('should reject with 400 when owner tries to share with self', async () => {
    const { service } = createFixture();

    await expect(
      service.grantPermission(
        MATERIAL_ID,
        OWNER_EXTERNAL_ID,
        { ownerName: 'Ana', granteeName: 'Ana' },
        { headerActorId: OWNER_EXTERNAL_ID },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject with 404 when non-owner tries to grant, list, or revoke', async () => {
    const { service, access } = createFixture();
    vi.mocked(access.resolveActor).mockResolvedValue({
      ownerId: GRANTEE_UUID,
      externalId: GRANTEE_EXTERNAL_ID,
      displayName: 'Maria Perez',
      scopes: ['syncnotes:read', 'syncnotes:write'],
    });

    await expect(
      service.grantPermission(
        MATERIAL_ID,
        'user-other-3',
        {},
        { headerActorId: GRANTEE_EXTERNAL_ID },
      ),
    ).rejects.toThrow(NotFoundException);

    await expect(
      service.listPermissions(MATERIAL_ID, {
        headerActorId: GRANTEE_EXTERNAL_ID,
      }),
    ).rejects.toThrow(NotFoundException);

    await expect(
      service.revokePermission(MATERIAL_ID, 'user-other-3', {
        headerActorId: GRANTEE_EXTERNAL_ID,
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('should list shared grantees when requested by the owner', async () => {
    const { service } = createFixture();

    const result = await service.listPermissions(MATERIAL_ID, {
      headerActorId: OWNER_EXTERNAL_ID,
    });

    expect(result).toEqual({
      items: [
        {
          granteeId: GRANTEE_EXTERNAL_ID,
          granteeName: 'Maria Perez',
          grantedAt: GRANTED_AT.toISOString(),
        },
      ],
    });
  });

  it('should revoke viewer access idempotently when requested by owner', async () => {
    const { service, repository } = createFixture();

    const result = await service.revokePermission(
      MATERIAL_ID,
      GRANTEE_EXTERNAL_ID,
      { headerActorId: OWNER_EXTERNAL_ID },
    );

    expect(repository.deleteViewerPermission).toHaveBeenCalledWith(
      MATERIAL_ID,
      GRANTEE_UUID,
    );
    expect(result).toEqual({ revoked: true });
    expect(SyncnotesErrorCode.CANNOT_SHARE_WITH_SELF).toBe(
      'CANNOT_SHARE_WITH_SELF',
    );
  });
});
