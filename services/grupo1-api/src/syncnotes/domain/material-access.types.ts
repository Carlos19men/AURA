import {
  AudienceType,
  ContentBlockType,
  MaterialStatus,
  MaterialVersionStatus,
  MaterialVisibility,
  OperationStatus,
  OperationType,
  PermissionRole,
  Prisma,
} from '@prisma/client';

/**
 * Injection token for the local/platform actor identity resolver boundary.
 *
 * External platform identity is not integrated yet; SyncNotes relies on this
 * injectable boundary (defaulting to local `Owner` resolution) and never trusts
 * client-declared scopes alone.
 */
export const SYNCNOTES_ACTOR_IDENTITY_RESOLVER = Symbol(
  'SYNCNOTES_ACTOR_IDENTITY_RESOLVER',
);

export type SyncnotesMaterialAccessRole = 'OWNER' | PermissionRole;

export type SyncnotesAccessErrorCode =
  | 'AUTHENTICATION_REQUIRED'
  | 'MATERIAL_NOT_FOUND'
  | 'MATERIAL_VERSION_NOT_FOUND'
  | 'CONTENT_BLOCK_NOT_FOUND'
  | 'OPERATION_NOT_FOUND'
  | 'MATERIAL_NOT_AUTHORIZED'
  | 'OPERATION_NOT_AUTHORIZED'
  | 'MATERIAL_ARCHIVED'
  | 'MATERIAL_REVOKED';

export interface SyncnotesActorIdentityInput {
  /**
   * Canonical `Owner.id` (UUID) or `Owner.externalId` of the requesting actor.
   */
  actorId?: string | null;
  /**
   * Compatibility alias used by existing local callers (`ownerId`).
   */
  ownerId?: string | null;
  /**
   * Optional query-sourced actor identifier (verified against header for conflicts).
   */
  queryActorId?: string | null;
  /**
   * Optional header-sourced actor identifier (verified against query for conflicts).
   */
  headerActorId?: string | null;
  /**
   * Optional client-declared scopes (e.g. `syncnotes:read`).
   * Scopes are NEVER trusted alone to grant material, version, content, or
   * operation access.
   */
  scopes?: readonly string[] | string | null;
  /**
   * Raw HTTP `Authorization` header carrying a delegated Bearer JWT from `chat-api`.
   * Required in integrated mode (`G1_AUTH_MODE=integrated`).
   */
  authorizationHeader?: string | string[] | null;
  /**
   * Required delegated scopes enforced when authenticating with a delegated Bearer JWT.
   */
  requiredScopes?: readonly string[] | null;
}

export interface SyncnotesResolvedActor {
  ownerId: string;
  externalId: string;
  displayName: string | null;
  /**
   * Normalized scopes retained for context only; never sufficient on their own
   * to authorize access to any resource.
   */
  scopes: string[];
}

export interface SyncnotesActorIdentityResolver {
  resolveActor(
    input: SyncnotesActorIdentityInput,
  ): Promise<SyncnotesResolvedActor | null> | SyncnotesResolvedActor | null;
}

export interface AuthorizedStudyMaterialSummary {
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
    displayName: string | null;
  };
}

export interface AuthorizedMaterialPermissionGrant {
  id: string;
  audience: AudienceType;
  role: PermissionRole;
}

export interface AuthorizedMaterialAccess {
  actor: SyncnotesResolvedActor;
  accessRole: SyncnotesMaterialAccessRole;
  grantedPermission: AuthorizedMaterialPermissionGrant | null;
  material: AuthorizedStudyMaterialSummary;
}

export interface AuthorizedMaterialRetirementAccess {
  actor: SyncnotesResolvedActor;
  accessRole: 'OWNER';
  material: AuthorizedStudyMaterialSummary;
}

export interface AuthorizedMaterialVersionRecord {
  id: string;
  materialId: string;
  versionNumber: number;
  status: MaterialVersionStatus;
  checksum: string | null;
  createdAt: Date;
}

export interface AuthorizedMaterialVersionAccess
  extends AuthorizedMaterialAccess {
  version: AuthorizedMaterialVersionRecord;
}

export interface AuthorizedContentBlockRecord {
  id: string;
  versionId: string;
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator: Prisma.JsonValue;
  createdAt: Date;
}

export interface AuthorizedContentBlocksAccess
  extends AuthorizedMaterialVersionAccess {
  blocks: AuthorizedContentBlockRecord[];
}

export interface AuthorizedContentBlockAccess
  extends AuthorizedMaterialVersionAccess {
  block: AuthorizedContentBlockRecord;
}

export interface AuthorizedOperationRecord {
  id: string;
  materialId: string;
  versionId: string | null;
  operationType: OperationType;
  status: OperationStatus;
  idempotencyKey: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  retentionUntil: Date | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

export interface AuthorizedOperationAccess extends AuthorizedMaterialAccess {
  operation: AuthorizedOperationRecord;
}

export interface AuthorizeMaterialVersionReadInput {
  materialId?: string;
  versionId?: string;
  versionNumber?: number;
}
