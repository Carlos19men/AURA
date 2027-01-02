import { Injectable } from '@nestjs/common';
import { AudienceType, PermissionRole } from '@prisma/client';
import { PrismaService } from '../prisma.service.js';

/** Persistence repository for SyncNotes material sharing permissions. */
@Injectable()
export class MaterialPermissionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Loads minimal material metadata required to authorize permission management. */
  findMaterialForPermission(materialId: string) {
    return this.prisma.studyMaterial.findUnique({
      where: { id: materialId },
      select: {
        id: true,
        ownerId: true,
        status: true,
      },
    });
  }

  /** Finds an owner by external identity identifier. */
  findOwnerByExternalId(externalId: string) {
    return this.prisma.owner.findUnique({
      where: { externalId },
    });
  }

  /** Updates an existing owner's display name. */
  updateOwnerDisplayName(id: string, displayName: string) {
    return this.prisma.owner.update({
      where: { id },
      data: { displayName },
    });
  }

  /** Upserts a grantee owner by externalId and updates displayName when provided. */
  upsertGranteeOwner(externalId: string, displayName: string | null) {
    return this.prisma.owner.upsert({
      where: { externalId },
      create: {
        externalId,
        displayName,
      },
      update: displayName !== null ? { displayName } : {},
    });
  }

  /** Idempotently grants USER + VIEWER permission on a material. */
  upsertViewerPermission(materialId: string, granteeId: string) {
    return this.prisma.materialPermission.upsert({
      where: {
        materialId_granteeId: {
          materialId,
          granteeId,
        },
      },
      create: {
        materialId,
        granteeId,
        audience: AudienceType.USER,
        role: PermissionRole.VIEWER,
      },
      update: {
        audience: AudienceType.USER,
        role: PermissionRole.VIEWER,
      },
    });
  }

  /** Revokes a grantee's permission on a material if present. */
  deleteViewerPermission(materialId: string, granteeId: string) {
    return this.prisma.materialPermission.deleteMany({
      where: {
        materialId,
        granteeId,
      },
    });
  }

  /** Lists all VIEWER permissions for a material ordered by grant timestamp. */
  findPermissionsByMaterial(materialId: string) {
    return this.prisma.materialPermission.findMany({
      where: {
        materialId,
        audience: AudienceType.USER,
        role: PermissionRole.VIEWER,
      },
      orderBy: { createdAt: 'asc' },
      include: {
        grantee: {
          select: {
            externalId: true,
            displayName: true,
          },
        },
      },
    });
  }
}
