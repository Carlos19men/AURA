import type { ResponseCompleteness } from '../../common/constants/http.constants.js';
import type {
  ReferenceKind,
  ResourceKind,
  ValidationScope,
} from '../domain/syncacademia.enums.js';
import type {
  KnownExceptionInput,
  WeeklyWindowInput,
} from '../domain/resource-catalog.policy.js';

/** Source block accepted and returned for resource references. */
export interface ResourceSourcePayload {
  sourceId: string;
  title: string;
  documentId: string | null;
  version: number;
  reviewedAt: string;
  validFrom: string;
  validUntil: string | null;
  validationScope: ValidationScope;
}

/** Resource record payload matching the SyncAcademia OpenAPI contract. */
export interface ResourceRecordPayload {
  resourceId: string;
  kind: ResourceKind;
  name: string;
  campus: string;
  location: string;
  capacity?: number;
  capabilities: string[];
  weeklyWindows: WeeklyWindowInput[];
  conditions: string[];
  requiresOnSiteConfirmation: boolean;
  knownExceptions: KnownExceptionInput[];
  source: ResourceSourcePayload;
}

/** Command accepted by `ResourceCatalogService.upsertResourceReference`. */
export interface UpsertResourceReferenceCommand {
  expectedVersion: number;
  kind: ReferenceKind;
  record: ResourceRecordPayload;
}

/** HTTP header context accompanying administrative reference writes. */
export interface UpsertReferenceContext {
  requestId: string;
  idempotencyKey?: string;
  confirmationId?: string;
}

/** Standard `{ requestId, generatedAt, completeness, warnings, missingFields }` metadata. */
export interface ResourceCatalogMeta {
  requestId: string;
  generatedAt: string;
  completeness: ResponseCompleteness;
  warnings: string[];
  missingFields: string[];
}

/** Envelope returned after creating or updating an administrative reference. */
export interface ReferenceRecordEnvelope {
  data: {
    referenceId: string;
    kind: ReferenceKind;
    version: number;
    updatedAt: string;
  };
  meta: ResourceCatalogMeta;
}

/** Filter and pagination query parameters accepted by `listResources`. */
export interface ListResourcesQuery {
  kind?: ResourceKind;
  campus?: string;
  capability?: string;
  limit?: number;
  cursor?: string;
}

/** Envelope returned by the resource catalog query endpoint. */
export interface ResourcePageEnvelope {
  data: {
    items: ResourceRecordPayload[];
    page: {
      nextCursor: string | null;
    };
  };
  meta: ResourceCatalogMeta;
}
