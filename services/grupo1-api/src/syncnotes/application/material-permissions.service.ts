import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MaterialStatus } from '@prisma/client';
import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
} from '../syncnotes.constants.js';
import type { SyncnotesActorIdentityInput } from '../domain/material-access.types.js';
import { MaterialPermissionsRepository } from '../infrastructure/persistence/material-permissions.repository.js';
import type {
  GrantMaterialPermissionDto,
  ListMaterialPermissionsResponseDto,
  MaterialPermissionItemDto,
} from '../presentation/dto/material-permissions.dto.js';
import { rethrowSyncnotesDependencyError } from '../presentation/syncnotes-problem-details.js';
import { isUuid } from './access/material-access.helpers.js';
import { MaterialAccessService } from './material-access.service.js';

function normalizeDisplayName(value?: string | null): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Manages explicit classmate VIEWER permissions on study materials. */
@Injectable()
export class MaterialPermissionsService {
  constructor(
    private readonly repository: MaterialPermissionsRepository,
    private readonly access: MaterialAccessService,
  ) {}

  /** Idempotently grants VIEWER access to a classmate for an owned material. */
  async grantPermission(
    materialIdRaw: string,
    granteeIdRaw: string,
    dto: GrantMaterialPermissionDto | undefined,
    requester: SyncnotesActorIdentityInput,
  ): Promise<MaterialPermissionItemDto> {
    try {
      const { actor, material } = await this.requireOwnedMaterial(
        materialIdRaw,
        requester,
      );
      const granteeExternalId = granteeIdRaw.trim();
      if (
        granteeExternalId.length === 0 ||
        granteeExternalId === actor.externalId ||
        granteeExternalId === actor.ownerId
      ) {
        throw new BadRequestException({
          code: SyncnotesErrorCode.CANNOT_SHARE_WITH_SELF,
          message: SyncnotesErrorMessage.CANNOT_SHARE_WITH_SELF,
        });
      }

      const ownerName = normalizeDisplayName(dto?.ownerName);
      if (ownerName !== null) {
        await this.repository.updateOwnerDisplayName(actor.ownerId, ownerName);
      }

      const granteeName = normalizeDisplayName(dto?.granteeName);
      const grantee = await this.repository.upsertGranteeOwner(
        granteeExternalId,
        granteeName,
      );

      const permission = await this.repository.upsertViewerPermission(
        material.id,
        grantee.id,
      );

      return {
        granteeId: grantee.externalId,
        granteeName: grantee.displayName ?? null,
        grantedAt: permission.createdAt.toISOString(),
      };
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }
  }

  /** Idempotently revokes a classmate's VIEWER access from an owned material. */
  async revokePermission(
    materialIdRaw: string,
    granteeIdRaw: string,
    requester: SyncnotesActorIdentityInput,
  ): Promise<{ revoked: true }> {
    try {
      const { material } = await this.requireOwnedMaterial(
        materialIdRaw,
        requester,
      );
      const granteeExternalId = granteeIdRaw.trim();
      const grantee =
        await this.repository.findOwnerByExternalId(granteeExternalId);

      if (grantee) {
        await this.repository.deleteViewerPermission(material.id, grantee.id);
      }

      return { revoked: true };
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }
  }

  /** Lists classmates who currently have VIEWER access to an owned material. */
  async listPermissions(
    materialIdRaw: string,
    requester: SyncnotesActorIdentityInput,
  ): Promise<ListMaterialPermissionsResponseDto> {
    try {
      const { material } = await this.requireOwnedMaterial(
        materialIdRaw,
        requester,
      );
      const rows = await this.repository.findPermissionsByMaterial(material.id);

      return {
        items: rows.map((row) => ({
          granteeId: row.grantee.externalId,
          granteeName: row.grantee.displayName ?? null,
          grantedAt: row.createdAt.toISOString(),
        })),
      };
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }
  }

  private async requireOwnedMaterial(
    materialIdRaw: string,
    requester: SyncnotesActorIdentityInput,
  ) {
    const actor = await this.access.resolveActor(requester, {
      unauthorizedCode: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
    });
    const materialId = materialIdRaw.trim();
    if (!isUuid(materialId)) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
        message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
      });
    }

    const material = await this.repository.findMaterialForPermission(materialId);
    if (
      !material ||
      material.status !== MaterialStatus.ACTIVE ||
      material.ownerId !== actor.ownerId
    ) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
        message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
      });
    }

    return { actor, material };
  }
}
