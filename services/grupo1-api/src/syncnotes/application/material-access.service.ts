import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AudienceType,
  MaterialStatus,
  MaterialVisibility,
  PermissionRole,
  Prisma,
} from '@prisma/client';
import { DelegatedAudience } from '../../common/auth/delegated-auth.constants.js';
import { PlatformDelegatedTokenVerifierService } from '../../common/auth/platform-delegated-token-verifier.service.js';
import {
  SyncnotesAccessRole,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
} from '../syncnotes.constants.js';
import { MaterialAccessRepository } from '../infrastructure/persistence/material-access.repository.js';
import { SYNCNOTES_ACTOR_IDENTITY_RESOLVER } from '../domain/material-access.types.js';
import type {
  AuthorizeMaterialVersionReadInput,
  AuthorizedContentBlockAccess,
  AuthorizedContentBlocksAccess,
  AuthorizedMaterialAccess,
  AuthorizedMaterialRetirementAccess,
  AuthorizedMaterialVersionAccess,
  AuthorizedOperationAccess,
  SyncnotesActorIdentityInput,
  SyncnotesActorIdentityResolver,
  SyncnotesResolvedActor,
} from '../domain/material-access.types.js';
import {
  createAuthenticationRequiredException,
  createUnauthorizedResourceException,
  createVersionNotFoundException,
  evaluateMaterialReadPolicy,
  extractCandidateActorId,
  isUuid,
  mapAuthorizedMaterialSummary,
  normalizeClientScopes,
  type EvaluatableMaterialRecord,
  type UnauthorizedResourceCode,
} from './access/material-access.helpers.js';

export { normalizeClientScopes };

@Injectable()
export class MaterialAccessService {
  private readonly tokenVerifier: PlatformDelegatedTokenVerifierService;

  constructor(
    private readonly repository: MaterialAccessRepository,
    @Optional()
    @Inject(SYNCNOTES_ACTOR_IDENTITY_RESOLVER)
    private readonly actorIdentityResolver?: SyncnotesActorIdentityResolver,
    @Optional()
    tokenVerifier?: PlatformDelegatedTokenVerifierService,
  ) {
    this.tokenVerifier =
      tokenVerifier ?? new PlatformDelegatedTokenVerifierService();
  }

  /** Returns true when SyncNotes is running in strict integrated auth mode. */
  isIntegratedMode(): boolean {
    return this.tokenVerifier.isIntegratedMode();
  }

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

    if (this.actorIdentityResolver) {
      const candidateId = extractCandidateActorId(input, unauthorizedCode);
      const scopes = normalizeClientScopes(input.scopes);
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

    const bearerToken = this.tokenVerifier.extractBearerToken(
      input.authorizationHeader ?? undefined,
    );
    if (this.tokenVerifier.isIntegratedMode() || bearerToken !== null) {
      return this.resolveActorFromDelegatedToken(
        input,
        bearerToken,
        unauthorizedCode,
      );
    }

    const candidateId = extractCandidateActorId(input, unauthorizedCode);
    const scopes = normalizeClientScopes(input.scopes);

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

  private async resolveActorFromDelegatedToken(
    input: SyncnotesActorIdentityInput,
    bearerToken: string | null,
    unauthorizedCode: UnauthorizedResourceCode,
  ): Promise<SyncnotesResolvedActor> {
    if (!bearerToken) {
      throw createAuthenticationRequiredException();
    }

    const verification = this.tokenVerifier.verifyBearerToken(
      bearerToken,
      DelegatedAudience.SYNCNOTES,
    );
    if (!verification.ok) {
      throw createAuthenticationRequiredException();
    }

    const requiredScopes = input.requiredScopes ?? [];
    const hasRequiredScopes = requiredScopes.every((scope) =>
      verification.identity.scopes.includes(scope),
    );
    if (!hasRequiredScopes) {
      throw createUnauthorizedResourceException(unauthorizedCode);
    }

    const subject = verification.identity.subject;
    let owner = await this.findOwnerByIdentifier(subject);
    if (!owner) {
      this.assertNoConflictingUntrustedIdentity(
        input,
        { id: subject, externalId: subject },
        subject,
        unauthorizedCode,
      );
      owner = await this.repository.provisionDelegatedOwner(subject);
    }

    this.assertNoConflictingUntrustedIdentity(
      input,
      owner,
      subject,
      unauthorizedCode,
    );

    return {
      ownerId: owner.id,
      externalId: owner.externalId,
      displayName: owner.displayName ?? null,
      scopes: verification.identity.scopes,
    };
  }

  private assertNoConflictingUntrustedIdentity(
    input: SyncnotesActorIdentityInput,
    owner: { id: string; externalId: string },
    verifiedSubject: string,
    unauthorizedCode: UnauthorizedResourceCode,
  ): void {
    const untrustedCandidateIds = [
      input.actorId,
      input.ownerId,
      input.queryActorId,
      input.headerActorId,
    ]
      .filter(
        (value): value is string =>
          typeof value === 'string' && value.trim().length > 0,
      )
      .map((value) => value.trim());

    for (const candidate of untrustedCandidateIds) {
      const matchesAuthenticatedOwner =
        candidate === owner.id ||
        candidate === owner.externalId ||
        candidate === verifiedSubject;
      if (!matchesAuthenticatedOwner) {
        throw createUnauthorizedResourceException(unauthorizedCode);
      }
    }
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
      const byId = await this.repository.findOwnerById(normalized);
      if (byId) {
        return {
          id: byId.id,
          externalId: byId.externalId,
          displayName: byId.displayName ?? null,
        };
      }
    }

    const byExternalId =
      await this.repository.findOwnerByExternalId(normalized);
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

    const material = (await this.repository.findMaterialWithOwner(
      materialId,
    )) as EvaluatableMaterialRecord | null;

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

    return {
      actor,
      accessRole: SyncnotesAccessRole.OWNER,
      material: mapAuthorizedMaterialSummary(material),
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

    const material = (await this.repository.findMaterialWithOwnerAndPermissions(
      materialId,
      actor.ownerId,
    )) as EvaluatableMaterialRecord | null;

    if (!material) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
        message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
      });
    }

    return evaluateMaterialReadPolicy(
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
      const version = await this.resolveVersionForMaterial(
        input,
        materialAccess.material.id,
      );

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

    const loadedVersion = await this.repository.findVersionWithMaterialAccess(
      versionId,
      actor.ownerId,
    );

    if (!loadedVersion || !loadedVersion.material) {
      throw createVersionNotFoundException();
    }

    const materialAccess = evaluateMaterialReadPolicy(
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

  private async resolveVersionForMaterial(
    input: AuthorizeMaterialVersionReadInput,
    materialId: string,
  ) {
    let version = null;

    if (input.versionId !== undefined) {
      const versionId = input.versionId.trim();
      if (!isUuid(versionId)) {
        throw createVersionNotFoundException();
      }
      const candidate = await this.repository.findVersionById(versionId);
      if (candidate && candidate.materialId === materialId) {
        version = candidate;
      }
    } else if (input.versionNumber !== undefined) {
      if (!Number.isInteger(input.versionNumber) || input.versionNumber <= 0) {
        throw createVersionNotFoundException();
      }
      version = await this.repository.findVersionByMaterialAndNumber(
        materialId,
        input.versionNumber,
      );
    } else {
      version = await this.repository.findLatestReadyVersion(materialId);
    }

    if (!version) {
      throw createVersionNotFoundException();
    }

    return version;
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

    const blocks = await this.repository.findContentBlocksByVersion(
      versionAccess.version.id,
    );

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

    const block = await this.repository.findContentBlockWithMaterialAccess(
      blockId,
      actor.ownerId,
    );

    if (!block || !block.version || !block.version.material) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.CONTENT_BLOCK_NOT_FOUND,
        message: SyncnotesErrorMessage.CONTENT_BLOCK_NOT_FOUND,
      });
    }

    const materialAccess = evaluateMaterialReadPolicy(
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

    const operation = await this.repository.findOperationWithMaterialAccess(
      operationId,
      actor.ownerId,
    );

    if (!operation || !operation.material) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.OPERATION_NOT_FOUND,
        message: SyncnotesErrorMessage.OPERATION_NOT_FOUND,
      });
    }

    const materialAccess = evaluateMaterialReadPolicy(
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
}
