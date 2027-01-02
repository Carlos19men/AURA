import type {
  AcademicResourceKind,
  ResourceValidationScope,
} from '../../domain/syncacademia.enums.js';
import type {
  KnownExceptionInput,
  WeeklyWindowInput,
} from '../../domain/resource-catalog.policy.js';

/** Injection token for SyncAcademia resource catalog persistence. */
export const RESOURCE_CATALOG_REPOSITORY_PORT = Symbol(
  'RESOURCE_CATALOG_REPOSITORY_PORT',
);

/** Current version of a persisted catalog resource. */
export interface ResourceVersionRecord {
  id: string;
  version: number;
}

/** Stored idempotency metadata for administrative reference writes. */
export interface ReferenceIdempotencyRecord {
  idempotencyKey: string;
  referenceId: string;
  actorId: string;
  requestHash: string;
  responseVersion: number;
  responseUpdatedAt: Date;
  expiresAt: Date;
}

/** Input passed to the repository to atomically create or update a resource. */
export interface UpsertResourcePersistenceInput {
  referenceId: string;
  expectedVersion: number;
  nextVersion: number;
  kind: AcademicResourceKind;
  name: string;
  campus: string;
  location: string;
  capacity: number | null;
  capabilities: string[];
  weeklyWindows: WeeklyWindowInput[];
  conditions: string[];
  knownExceptions: KnownExceptionInput[];
  sourceTitle: string;
  sourceDocumentId: string | null;
  validationScope: ResourceValidationScope;
  validFrom: string;
  validUntil: string | null;
  reviewedAt: Date;
  reviewedBy: string;
  correlationId: string;
  idempotencyKey: string;
  requestHash: string;
  idempotencyExpiresAt: Date;
}

/** Outcomes produced by an optimistic resource write. */
export const ResourceWriteStatus = {
  SAVED: 'saved',
  CONFLICT: 'conflict',
  NOT_FOUND: 'not_found',
} as const;

export type ResourceWriteStatus =
  (typeof ResourceWriteStatus)[keyof typeof ResourceWriteStatus];

/** Outcome of persisting a resource reference under optimistic concurrency. */
export type UpsertResourcePersistenceResult =
  | { status: typeof ResourceWriteStatus.SAVED; version: number; updatedAt: Date }
  | { status: typeof ResourceWriteStatus.CONFLICT }
  | { status: typeof ResourceWriteStatus.NOT_FOUND };

/** Persistence port owning SyncAcademia resource catalog tables. */
export interface ResourceCatalogRepositoryPort {
  findByReferenceId(referenceId: string): Promise<ResourceVersionRecord | null>;
  findIdempotencyRecord(
    idempotencyKey: string,
  ): Promise<ReferenceIdempotencyRecord | null>;
  upsertResourceReference(
    input: UpsertResourcePersistenceInput,
  ): Promise<UpsertResourcePersistenceResult>;
}
