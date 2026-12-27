import type {
  ResourceKind,
  ValidationScope,
} from '../../domain/syncacademia.enums.js';
import type {
  KnownExceptionInput,
  WeeklyWindowInput,
} from '../../domain/resource-catalog.policy.js';

/** Injection token for SyncAcademia resource catalog persistence. */
export const RESOURCE_CATALOG_REPOSITORY_PORT = Symbol(
  'RESOURCE_CATALOG_REPOSITORY_PORT',
);

/** Persisted source metadata associated with a catalog resource. */
export interface ResourceSourceRecord {
  sourceId: string;
  title: string;
  documentId: string | null;
  version: number;
  reviewedAt: Date;
  validFrom: string;
  validUntil: string | null;
  validationScope: ValidationScope;
}

/** Persisted orientative resource with schedule windows and provenance. */
export interface ResourceCatalogRecord {
  id: string;
  externalId: string;
  kind: ResourceKind;
  name: string;
  campus: string;
  location: string;
  capacity: number | null;
  capabilities: string[];
  weeklyWindows: WeeklyWindowInput[];
  conditions: string[];
  requiresOnSiteConfirmation: true;
  knownExceptions: KnownExceptionInput[];
  version: number;
  updatedAt: Date;
  source: ResourceSourceRecord;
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
  externalId: string;
  expectedVersion: number;
  nextVersion: number;
  kind: ResourceKind;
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
  validationScope: ValidationScope;
  validFrom: string;
  validUntil: string | null;
  reviewedAt: Date;
  reviewedBy: string;
  idempotencyKey: string;
  requestHash: string;
  idempotencyExpiresAt: Date;
}

/** Filter and pagination arguments for querying currently valid resources. */
export interface ListCurrentResourcesFilter {
  kind?: ResourceKind;
  campus?: string;
  capability?: string;
  limit: number;
  afterExternalId?: string;
  referenceDate: Date;
}

/** Paginated list result returned by the resource catalog repository. */
export interface ResourceCatalogListResult {
  items: ResourceCatalogRecord[];
  hasMore: boolean;
  excludedExpiredCount: number;
}

/** Outcome of persisting a resource reference under optimistic concurrency. */
export type UpsertResourcePersistenceResult =
  | { status: 'saved'; version: number; updatedAt: Date }
  | { status: 'conflict' }
  | { status: 'not_found' };

/** Persistence port owning SyncAcademia resource catalog tables. */
export interface ResourceCatalogRepositoryPort {
  findByExternalId(externalId: string): Promise<ResourceCatalogRecord | null>;
  findIdempotencyRecord(
    idempotencyKey: string,
  ): Promise<ReferenceIdempotencyRecord | null>;
  upsertResourceReference(
    input: UpsertResourcePersistenceInput,
  ): Promise<UpsertResourcePersistenceResult>;
  listCurrentResources(
    filter: ListCurrentResourcesFilter,
  ): Promise<ResourceCatalogListResult>;
}
