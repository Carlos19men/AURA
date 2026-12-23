import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AudienceType,
  MaterialStatus,
  MaterialVisibility,
  PermissionRole,
  Prisma,
} from '@prisma/client';
import { UUID_V1_TO_V5_PATTERN } from '../../common/constants/http.constants.js';
import {
  SyncnotesAccessRole,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
} from '../syncnotes.constants.js';
import { PrismaService } from '../infrastructure/prisma.service.js';
import { SYNCNOTES_ACTOR_IDENTITY_RESOLVER } from '../domain/material-access.types.js';
import type {
  AuthorizeMaterialVersionReadInput,
  AuthorizedContentBlockAccess,
  AuthorizedContentBlocksAccess,
  AuthorizedMaterialAccess,
  AuthorizedMaterialPermissionGrant,
  AuthorizedMaterialRetirementAccess,
  AuthorizedMaterialVersionAccess,
  AuthorizedOperationAccess,
  AuthorizedStudyMaterialSummary,
  SyncnotesActorIdentityInput,
  SyncnotesActorIdentityResolver,
  SyncnotesMaterialAccessRole,
  SyncnotesResolvedActor,
} from '../domain/material-access.types.js';

type UnauthorizedResourceCode =
  | typeof SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED
  | typeof SyncnotesErrorCode.OPERATION_NOT_AUTHORIZED;

interface EvaluatableMaterialPermission {
  id: string;
  granteeId: string;
  audience: AudienceType;
  role: PermissionRole;
}

interface EvaluatableMaterialRecord {
  id: string;
  ownerId: string;
  subjectId: string;
  periodId: string;
  title: string;
  visibility: MaterialVisibility;
  status: MaterialStatus;
  retentionUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
  owner: {
    id: string;
    externalId: string;
    displayName?: string | null;
  };
  permissions?: EvaluatableMaterialPermission[];
}

@Injectable()
export class MaterialAccessService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(SYNCNOTES_ACTOR_IDENTITY_RESOLVER)
    private readonly actorIdentityResolver?: SyncnotesActorIdentityResolver,
  ) {}

  getDefaultVisibility(): MaterialVisibility {
    return MaterialVisibility.PRIVATE;
  }

  /**
   * Resolves the requesting SyncNotes actor through the injectable boundary (or
   * local `Owner` persistence by default). Client scopes alone NEVER grant
   * identity or access.
   */
  async resolveActor(
    input: SyncnotesActorIdentityInput,
    options?: {
      unauthorizedCode?: UnauthorizedResourceCode;
    },
  ): Promise<SyncnotesResolvedActor> {
    const unauthorizedCode =
      options?.unauthorizedCode ?? SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED;
    const candidateId = extractCandidateActorId(input, unauthorizedCode);
    const scopes = normalizeClientScopes(input.scopes);

    if (this.actorIdentityResolver) {
      const resolved = await this.actorIdentityResolver.resolveActor({
        ...input,
        actorId: candidateId ?? undefined,
        scopes,
      });

      if (resolved && resolved.ownerId.trim().length > 0) {
        return {
          ownerId: resolved.ownerId.trim(),
          externalId: resolved.externalId.trim(),
          displayName: resolved.displayName ?? null,
          scopes: normalizeClientScopes(
            resolved.scopes.length > 0 ? resolved.scopes : scopes,
          ),
        };
      }

      if (candidateId === null) {
        throw createAuthenticationRequiredException();
      }
      throw createUnauthorizedResourceException(unauthorizedCode);
    }

    if (candidateId === null) {
      throw createAuthenticationRequiredException();
    }

    const owner = await this.findOwnerByIdentifier(candidateId);
    if (!owner) {
      throw createUnauthorizedResourceException(unauthorizedCode);
    }

    return {
      ownerId: owner.id,
      externalId: owner.externalId,
      displayName: owner.displayName ?? null,
      scopes,
    };
  }

  /**
   * Resolves a local `Owner` record by UUID (`id`) or `externalId`.
   */
  async findOwnerByIdentifier(identifier: string): Promise<{
    id: string;
    externalId: string;
    displayName: string | null;
  } | null> {
    const normalized = identifier.trim();
    if (normalized.length === 0) {
      return null;
    }

    if (isUuid(normalized)) {
      const byId = await this.prisma.owner.findUnique({
        where: { id: normalized },
      });
      if (byId) {
        return {
          id: byId.id,
          externalId: byId.externalId,
          displayName: byId.displayName ?? null,
        };
      }
    }

    const byExternalId = await this.prisma.owner.findUnique({
      where: { externalId: normalized },
    });
    if (!byExternalId) {
      return null;
    }

    return {
      id: byExternalId.id,
      externalId: byExternalId.externalId,
      displayName: byExternalId.displayName ?? null,
    };
  }

  /**
   * Reusable Prisma filter for listing/querying only `ACTIVE` study materials
   * that the resolved actor owns or has an explicit `USER` + `VIEWER`
   * `MaterialPermission` for.
   */
  buildReadableMaterialsWhere(
    actor: Pick<SyncnotesResolvedActor, 'ownerId'>,
  ): Prisma.StudyMaterialWhereInput {
    return {
      status: MaterialStatus.ACTIVE,
      OR: [
        { ownerId: actor.ownerId },
        {
          permissions: {
            some: {
              granteeId: actor.ownerId,
              audience: AudienceType.USER,
              role: PermissionRole.VIEWER,
            },
          },
        },
      ],
    };
  }

  /**
   * Authorizes read access to a `StudyMaterial` for the requesting actor.
   *
   * Policy:
   * - Requires a resolved actor identity (client scopes alone are rejected).
   * - Rejects unknown/invalid `materialId` with 404.
   * - Allows ONLY the owner or an explicit `MaterialPermission` (`USER`, `VIEWER`).
   * - Rejects cross-owner access with 403 (even if `visibility === SHARED`).
   * - Rejects `ARCHIVED` and `REVOKED` materials with 403.
   */
  async authorizeMaterialRead(
    materialIdRaw: string,
    actorInput: SyncnotesActorIdentityInput,
  ): Promise<AuthorizedMaterialAccess> {
    const actor = await this.resolveActor(actorInput, {
      unauthorizedCode: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
    });

    return this.authorizeMaterialReadForActor(materialIdRaw, actor);
  }

  /**
   * Authorizes logical retirement (`REVOKED`) of a `StudyMaterial` for the
   * requesting actor.
   *
   * Policy:
   * - Requires a resolved actor identity (client scopes or confirmation headers
   *   alone NEVER grant identity or administrative privileges).
   * - Rejects unknown/invalid `materialId` with 404.
   * - Allows ONLY the material owner (`material.ownerId === actor.ownerId`).
   *   SyncNotes currently has no persisted administrative permission model
   *   (`PermissionRole` only supports `VIEWER`), so viewers, cross-users, and
   *   client-declared admin scopes are strictly rejected with 403.
   * - Allows already-`REVOKED` materials for the owner so repeated authorized
   *   retirement can be handled idempotently without ever restoring access,
   *   while still denying non-owners with 403 without leaking revoked state.
   */
  async authorizeMaterialRetirement(
    materialIdRaw: string,
    actorInput: SyncnotesActorIdentityInput,
  ): Promise<AuthorizedMaterialRetirementAccess> {
    const actor = await this.resolveActor(actorInput, {
      unauthorizedCode: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
    });

    const materialId = materialIdRaw?.trim();
    if (!materialId || !isUuid(materialId)) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
        message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
      });
    }

    const material = (await this.prisma.studyMaterial.findUnique({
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
    })) as EvaluatableMaterialRecord | null;

    if (!material) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
        message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
      });
    }

    if (material.ownerId !== actor.ownerId) {
      throw new ForbiddenException({
        code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
        message: SyncnotesErrorMessage.RETIRE_OWNER_ONLY,
      });
    }

    const summary: AuthorizedStudyMaterialSummary = {
      id: material.id,
      ownerId: material.ownerId,
      subjectId: material.subjectId,
      periodId: material.periodId,
      title: material.title,
      visibility: material.visibility ?? MaterialVisibility.PRIVATE,
      status: material.status,
      retentionUntil: material.retentionUntil ?? null,
      createdAt: material.createdAt,
      updatedAt: material.updatedAt,
      owner: {
        id: material.owner.id,
        externalId: material.owner.externalId,
        displayName: material.owner.displayName ?? null,
      },
    };

    return {
      actor,
      accessRole: SyncnotesAccessRole.OWNER,
      material: summary,
    };
  }

  private async authorizeMaterialReadForActor(
    materialIdRaw: string,
    actor: SyncnotesResolvedActor,
  ): Promise<AuthorizedMaterialAccess> {
    const materialId = materialIdRaw?.trim();
    if (!materialId || !isUuid(materialId)) {
      throw new NotFoundException({
        code: 'MATERIAL_NOT_FOUND',
        message: 'Study material was not found',
      });
    }

    const material = (await this.prisma.studyMaterial.findUnique({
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
            granteeId: actor.ownerId,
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
    })) as EvaluatableMaterialRecord | null;

    if (!material) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
        message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
      });
    }

    return this.evaluateMaterialReadPolicy(
      material,
      actor,
      SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
    );
  }

  /**
   * Authorizes read access to a `MaterialVersion` via its parent `StudyMaterial`.
   * Knowing a `versionId` alone never grants access to another user's material.
   */
  async authorizeMaterialVersionRead(
    input: AuthorizeMaterialVersionReadInput,
    actorInput: SyncnotesActorIdentityInput,
  ): Promise<AuthorizedMaterialVersionAccess> {
    const actor = await this.resolveActor(actorInput, {
      unauthorizedCode: 'MATERIAL_NOT_AUTHORIZED',
    });

    if (input.materialId !== undefined) {
      const materialAccess = await this.authorizeMaterialReadForActor(
        input.materialId,
        actor,
      );

      let version: {
        id: string;
        materialId: string;
        versionNumber: number;
        status: AuthorizedMaterialVersionAccess['version']['status'];
        checksum: string | null;
        createdAt: Date;
      } | null = null;

      if (input.versionId !== undefined) {
        const versionId = input.versionId.trim();
        if (!isUuid(versionId)) {
          throw createVersionNotFoundException();
        }
        const candidate = await this.prisma.materialVersion.findUnique({
          where: { id: versionId },
        });
        if (candidate && candidate.materialId === materialAccess.material.id) {
          version = candidate;
        }
      } else if (input.versionNumber !== undefined) {
        if (
          !Number.isInteger(input.versionNumber) ||
          input.versionNumber <= 0
        ) {
          throw createVersionNotFoundException();
        }
        version = await this.prisma.materialVersion.findFirst({
          where: {
            materialId: materialAccess.material.id,
            versionNumber: input.versionNumber,
          },
        });
      } else {
        version = await this.prisma.materialVersion.findFirst({
          where: {
            materialId: materialAccess.material.id,
            status: 'READY',
          },
          orderBy: { versionNumber: 'desc' },
        });
      }

      if (!version) {
        throw createVersionNotFoundException();
      }

      return {
        ...materialAccess,
        version: {
          id: version.id,
          materialId: version.materialId,
          versionNumber: version.versionNumber,
          status: version.status,
          checksum: version.checksum ?? null,
          createdAt: version.createdAt,
        },
      };
    }

    const versionId = input.versionId?.trim();
    if (!versionId || !isUuid(versionId)) {
      throw createVersionNotFoundException();
    }

    const loadedVersion = await this.prisma.materialVersion.findUnique({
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
                granteeId: actor.ownerId,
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

    if (!loadedVersion || !loadedVersion.material) {
      throw createVersionNotFoundException();
    }

    const materialAccess = this.evaluateMaterialReadPolicy(
      loadedVersion.material as EvaluatableMaterialRecord,
      actor,
      'MATERIAL_NOT_AUTHORIZED',
    );

    return {
      ...materialAccess,
      version: {
        id: loadedVersion.id,
        materialId: loadedVersion.materialId,
        versionNumber: loadedVersion.versionNumber,
        status: loadedVersion.status,
        checksum: loadedVersion.checksum ?? null,
        createdAt: loadedVersion.createdAt,
      },
    };
  }

  /**
   * Authorizes read access to all `ContentBlock` records of a material version.
   */
  async authorizeContentBlocksRead(
    input: AuthorizeMaterialVersionReadInput,
    actorInput: SyncnotesActorIdentityInput,
  ): Promise<AuthorizedContentBlocksAccess> {
    const versionAccess = await this.authorizeMaterialVersionRead(
      input,
      actorInput,
    );

    const blocks = await this.prisma.contentBlock.findMany({
      where: { versionId: versionAccess.version.id },
      orderBy: { ordinal: 'asc' },
    });

    return {
      ...versionAccess,
      blocks: blocks.map((block) => ({
        id: block.id,
        versionId: block.versionId,
        ordinal: block.ordinal,
        blockType: block.blockType,
        text: block.text,
        sourceLocator: block.sourceLocator,
        createdAt: block.createdAt,
      })),
    };
  }

  /**
   * Authorizes read access to a single `ContentBlock` by its ID, verifying
   * authorization on the owning `StudyMaterial` first.
   */
  async authorizeContentBlockRead(
    blockIdRaw: string,
    actorInput: SyncnotesActorIdentityInput,
  ): Promise<AuthorizedContentBlockAccess> {
    const actor = await this.resolveActor(actorInput, {
      unauthorizedCode: 'MATERIAL_NOT_AUTHORIZED',
    });

    const blockId = blockIdRaw?.trim();
    if (!blockId || !isUuid(blockId)) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.CONTENT_BLOCK_NOT_FOUND,
        message: SyncnotesErrorMessage.CONTENT_BLOCK_NOT_FOUND,
      });
    }

    const block = await this.prisma.contentBlock.findUnique({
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
                    granteeId: actor.ownerId,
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

    if (!block || !block.version || !block.version.material) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.CONTENT_BLOCK_NOT_FOUND,
        message: SyncnotesErrorMessage.CONTENT_BLOCK_NOT_FOUND,
      });
    }

    const materialAccess = this.evaluateMaterialReadPolicy(
      block.version.material as EvaluatableMaterialRecord,
      actor,
      SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
    );

    return {
      ...materialAccess,
      version: {
        id: block.version.id,
        materialId: block.version.materialId,
        versionNumber: block.version.versionNumber,
        status: block.version.status,
        checksum: block.version.checksum ?? null,
        createdAt: block.version.createdAt,
      },
      block: {
        id: block.id,
        versionId: block.versionId,
        ordinal: block.ordinal,
        blockType: block.blockType,
        text: block.text,
        sourceLocator: block.sourceLocator,
        createdAt: block.createdAt,
      },
    };
  }

  /**
   * Authorizes read access to a `ProcessingOperation` via its associated
   * `StudyMaterial`. Knowing an `operationId` alone never grants access.
   */
  async authorizeOperationRead(
    operationIdRaw: string,
    actorInput: SyncnotesActorIdentityInput,
  ): Promise<AuthorizedOperationAccess> {
    const actor = await this.resolveActor(actorInput, {
      unauthorizedCode: SyncnotesErrorCode.OPERATION_NOT_AUTHORIZED,
    });

    const operationId = operationIdRaw?.trim();
    if (!operationId || !isUuid(operationId)) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.OPERATION_NOT_FOUND,
        message: SyncnotesErrorMessage.OPERATION_NOT_FOUND,
      });
    }

    const operation = await this.prisma.processingOperation.findUnique({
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
                granteeId: actor.ownerId,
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

    if (!operation || !operation.material) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.OPERATION_NOT_FOUND,
        message: SyncnotesErrorMessage.OPERATION_NOT_FOUND,
      });
    }

    const materialAccess = this.evaluateMaterialReadPolicy(
      operation.material as EvaluatableMaterialRecord,
      actor,
      SyncnotesErrorCode.OPERATION_NOT_AUTHORIZED,
    );

    return {
      ...materialAccess,
      operation: {
        id: operation.id,
        materialId: operation.materialId,
        versionId: operation.versionId ?? null,
        operationType: operation.operationType,
        status: operation.status,
        idempotencyKey: operation.idempotencyKey ?? null,
        errorCode: operation.errorCode ?? null,
        errorMessage: operation.errorMessage ?? null,
        retentionUntil: operation.retentionUntil ?? null,
        createdAt: operation.createdAt,
        startedAt: operation.startedAt ?? null,
        completedAt: operation.completedAt ?? null,
      },
    };
  }

  private evaluateMaterialReadPolicy(
    material: EvaluatableMaterialRecord,
    actor: SyncnotesResolvedActor,
    unauthorizedCode: UnauthorizedResourceCode,
  ): AuthorizedMaterialAccess {
    const isOwner = material.ownerId === actor.ownerId;
    const explicitViewerPermission = isOwner
      ? null
      : ((material.permissions ?? []).find(
          (permission) =>
            permission.granteeId === actor.ownerId &&
            permission.audience === AudienceType.USER &&
            permission.role === PermissionRole.VIEWER,
        ) ?? null);

    if (!isOwner && !explicitViewerPermission) {
      throw createUnauthorizedResourceException(unauthorizedCode);
    }

    if (material.status === MaterialStatus.REVOKED) {
      throw new ForbiddenException({
        code: SyncnotesErrorCode.MATERIAL_REVOKED,
        message: SyncnotesErrorMessage.MATERIAL_REVOKED,
      });
    }

    if (material.status === MaterialStatus.ARCHIVED) {
      throw new ForbiddenException({
        code: SyncnotesErrorCode.MATERIAL_ARCHIVED,
        message: SyncnotesErrorMessage.MATERIAL_ARCHIVED,
      });
    }

    if (material.status !== MaterialStatus.ACTIVE) {
      throw createUnauthorizedResourceException(unauthorizedCode);
    }

    const accessRole: SyncnotesMaterialAccessRole = isOwner
      ? SyncnotesAccessRole.OWNER
      : PermissionRole.VIEWER;

    const grantedPermission: AuthorizedMaterialPermissionGrant | null =
      explicitViewerPermission
        ? {
            id: explicitViewerPermission.id,
            audience: explicitViewerPermission.audience,
            role: explicitViewerPermission.role,
          }
        : null;

    const summary: AuthorizedStudyMaterialSummary = {
      id: material.id,
      ownerId: material.ownerId,
      subjectId: material.subjectId,
      periodId: material.periodId,
      title: material.title,
      visibility: material.visibility ?? MaterialVisibility.PRIVATE,
      status: material.status,
      retentionUntil: material.retentionUntil ?? null,
      createdAt: material.createdAt,
      updatedAt: material.updatedAt,
      owner: {
        id: material.owner.id,
        externalId: material.owner.externalId,
        displayName: material.owner.displayName ?? null,
      },
    };

    return {
      actor,
      accessRole,
      grantedPermission,
      material: summary,
    };
  }
}

export function normalizeClientScopes(
  raw?: readonly string[] | string | null,
): string[] {
  if (!raw) {
    return [];
  }

  const parts = Array.isArray(raw) ? raw : [raw];
  const unique = new Set<string>();
  for (const entry of parts) {
    if (typeof entry !== 'string') {
      continue;
    }
    for (const token of entry.split(/[\s,]+/)) {
      const normalized = token.trim();
      if (normalized.length > 0) {
        unique.add(normalized);
      }
    }
  }
  return [...unique];
}

function extractCandidateActorId(
  input: SyncnotesActorIdentityInput,
  conflictCode: UnauthorizedResourceCode,
): string | null {
  const provided: string[] = [];

  for (const value of [
    input.actorId,
    input.ownerId,
    input.queryActorId,
    input.headerActorId,
  ]) {
    if (value !== undefined && value !== null) {
      provided.push(value.trim());
    }
  }

  if (provided.length === 0) {
    return null;
  }

  const first = provided[0]!;
  for (let i = 1; i < provided.length; i += 1) {
    if (provided[i] !== first) {
      throw createUnauthorizedResourceException(conflictCode);
    }
  }

  return first.length > 0 ? first : null;
}

function createAuthenticationRequiredException(): UnauthorizedException {
  return new UnauthorizedException({
    code: SyncnotesErrorCode.AUTHENTICATION_REQUIRED,
    message: SyncnotesErrorMessage.ACTOR_IDENTITY_REQUIRED,
  });
}

function createUnauthorizedResourceException(
  code: UnauthorizedResourceCode,
): ForbiddenException {
  return new ForbiddenException({
    code,
    message:
      code === SyncnotesErrorCode.OPERATION_NOT_AUTHORIZED
        ? SyncnotesErrorMessage.OPERATION_NOT_OWNED
        : SyncnotesErrorMessage.MATERIAL_NOT_AUTHORIZED_ACCESS,
  });
}

function createVersionNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: SyncnotesErrorCode.MATERIAL_VERSION_NOT_FOUND,
    message: SyncnotesErrorMessage.MATERIAL_VERSION_NOT_FOUND,
  });
}

function isUuid(value: string): boolean {
  return UUID_V1_TO_V5_PATTERN.test(value);
}
