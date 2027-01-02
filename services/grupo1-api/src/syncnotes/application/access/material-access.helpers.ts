import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AudienceType,
  MaterialStatus,
  MaterialVisibility,
  PermissionRole,
} from '@prisma/client';
import { UUID_V1_TO_V5_PATTERN } from '../../../common/constants/http.constants.js';
import {
  SyncnotesAccessRole,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
} from '../../syncnotes.constants.js';
import type {
  AuthorizedMaterialAccess,
  AuthorizedMaterialPermissionGrant,
  AuthorizedStudyMaterialSummary,
  SyncnotesActorIdentityInput,
  SyncnotesMaterialAccessRole,
  SyncnotesResolvedActor,
} from '../../domain/material-access.types.js';

/** Error code used when an actor is not authorized to access a resource. */
export type UnauthorizedResourceCode =
  | typeof SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED
  | typeof SyncnotesErrorCode.OPERATION_NOT_AUTHORIZED;

/** Minimal permission projection needed to evaluate read access. */
export interface EvaluatableMaterialPermission {
  id: string;
  granteeId: string;
  audience: AudienceType;
  role: PermissionRole;
}

/** Minimal material projection needed to evaluate read or retirement access. */
export interface EvaluatableMaterialRecord {
  id: string;
  ownerId: string;
  subjectId: string;
  periodId: string;
  nrc?: string | null;
  teacherName?: string | null;
  termCut?: number | null;
  topic?: string | null;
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

/**
 * Normalizes comma- or whitespace-delimited client scopes into a unique list.
 */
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

/**
 * Extracts and validates a single consistent candidate actor ID from request inputs.
 */
export function extractCandidateActorId(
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

/** Creates an UnauthorizedException for missing actor identity. */
export function createAuthenticationRequiredException(): UnauthorizedException {
  return new UnauthorizedException({
    code: SyncnotesErrorCode.AUTHENTICATION_REQUIRED,
    message: SyncnotesErrorMessage.ACTOR_IDENTITY_REQUIRED,
  });
}

/** Creates a ForbiddenException for unauthorized material or operation access. */
export function createUnauthorizedResourceException(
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

/** Creates a NotFoundException for a missing or invalid material version ID. */
export function createVersionNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: SyncnotesErrorCode.MATERIAL_VERSION_NOT_FOUND,
    message: SyncnotesErrorMessage.MATERIAL_VERSION_NOT_FOUND,
  });
}

/** Tests whether a string matches UUID v1-v5 format. */
export function isUuid(value: string): boolean {
  return UUID_V1_TO_V5_PATTERN.test(value);
}

/** Maps a loaded material record to the public authorized summary projection. */
export function mapAuthorizedMaterialSummary(
  material: EvaluatableMaterialRecord,
): AuthorizedStudyMaterialSummary {
  return {
    id: material.id,
    ownerId: material.ownerId,
    subjectId: material.subjectId,
    periodId: material.periodId,
    nrc: material.nrc ?? null,
    teacherName: material.teacherName ?? null,
    termCut: material.termCut ?? null,
    topic: material.topic ?? null,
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
}

/**
 * Evaluates read authorization for an already-loaded material record.
 */
export function evaluateMaterialReadPolicy(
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

  return {
    actor,
    accessRole,
    grantedPermission,
    material: mapAuthorizedMaterialSummary(material),
  };
}
