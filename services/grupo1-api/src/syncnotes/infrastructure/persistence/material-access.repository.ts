import { Injectable } from '@nestjs/common';
import { AudienceType, PermissionRole } from '@prisma/client';
import { PrismaService } from '../prisma.service.js';

/**
 * Persistence repository for SyncNotes material authorization queries.
 */
@Injectable()
export class MaterialAccessRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Finds an owner by primary UUID identifier.
   */
  findOwnerById(id: string) {
    return this.prisma.owner.findUnique({
      where: { id },
    });
  }

  /**
   * Finds an owner by external identity identifier.
   */
  findOwnerByExternalId(externalId: string) {
    return this.prisma.owner.findUnique({
      where: { externalId },
    });
  }

  /** Creates an owner for a verified delegated subject exactly once. */
  provisionDelegatedOwner(externalId: string) {
    return this.prisma.owner.upsert({
      where: { externalId },
      create: { externalId },
      update: {},
    });
  }

  /**
   * Loads a study material with its owner metadata.
   */
  findMaterialWithOwner(materialId: string) {
    return this.prisma.studyMaterial.findUnique({
      where: { id: materialId },
      include: {
        owner: {
          select: {
            id: true,
            externalId: true,
            displayName: true,
          },
        },
      },
    });
  }

  /**
   * Loads a study material with its owner and explicit viewer permissions for the grantee.
   */
  findMaterialWithOwnerAndPermissions(materialId: string, granteeId: string) {
    return this.prisma.studyMaterial.findUnique({
      where: { id: materialId },
      include: {
        owner: {
          select: {
            id: true,
            externalId: true,
            displayName: true,
          },
        },
        permissions: {
          where: {
            granteeId,
            audience: AudienceType.USER,
            role: PermissionRole.VIEWER,
          },
          select: {
            id: true,
            granteeId: true,
            audience: true,
            role: true,
          },
        },
      },
    });
  }

  /**
   * Finds a material version by primary UUID identifier.
   */
  findVersionById(versionId: string) {
    return this.prisma.materialVersion.findUnique({
      where: { id: versionId },
    });
  }

  /**
   * Finds a material version by parent material ID and version number.
   */
  findVersionByMaterialAndNumber(materialId: string, versionNumber: number) {
    return this.prisma.materialVersion.findFirst({
      where: {
        materialId,
        versionNumber,
      },
    });
  }

  /**
   * Finds the highest-numbered READY version for a material.
   */
  findLatestReadyVersion(materialId: string) {
    return this.prisma.materialVersion.findFirst({
      where: {
        materialId,
        status: 'READY',
      },
      orderBy: { versionNumber: 'desc' },
    });
  }

  /**
   * Loads a material version with its parent material, owner, and grantee permissions.
   */
  findVersionWithMaterialAccess(versionId: string, granteeId: string) {
    return this.prisma.materialVersion.findUnique({
      where: { id: versionId },
      include: {
        material: {
          include: {
            owner: {
              select: {
                id: true,
                externalId: true,
                displayName: true,
              },
            },
            permissions: {
              where: {
                granteeId,
                audience: AudienceType.USER,
                role: PermissionRole.VIEWER,
              },
              select: {
                id: true,
                granteeId: true,
                audience: true,
                role: true,
              },
            },
          },
        },
      },
    });
  }

  /**
   * Loads all content blocks for a version ordered by ascending ordinal.
   */
  findContentBlocksByVersion(versionId: string) {
    return this.prisma.contentBlock.findMany({
      where: { versionId },
      orderBy: { ordinal: 'asc' },
    });
  }

  /**
   * Loads a content block with its version, parent material, owner, and grantee permissions.
   */
  findContentBlockWithMaterialAccess(blockId: string, granteeId: string) {
    return this.prisma.contentBlock.findUnique({
      where: { id: blockId },
      include: {
        version: {
          include: {
            material: {
              include: {
                owner: {
                  select: {
                    id: true,
                    externalId: true,
                    displayName: true,
                  },
                },
                permissions: {
                  where: {
                    granteeId,
                    audience: AudienceType.USER,
                    role: PermissionRole.VIEWER,
                  },
                  select: {
                    id: true,
                    granteeId: true,
                    audience: true,
                    role: true,
                  },
                },
              },
            },
          },
        },
      },
    });
  }

  /**
   * Loads a processing operation with its parent material, owner, and grantee permissions.
   */
  findOperationWithMaterialAccess(operationId: string, granteeId: string) {
    return this.prisma.processingOperation.findUnique({
      where: { id: operationId },
      include: {
        material: {
          include: {
            owner: {
              select: {
                id: true,
                externalId: true,
                displayName: true,
              },
            },
            permissions: {
              where: {
                granteeId,
                audience: AudienceType.USER,
                role: PermissionRole.VIEWER,
              },
              select: {
                id: true,
                granteeId: true,
                audience: true,
                role: true,
              },
            },
          },
        },
      },
    });
  }
}
