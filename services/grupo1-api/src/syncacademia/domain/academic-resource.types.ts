import type { ResponseCompleteness } from '../../common/constants/http.constants.js';
import type {
  AcademicResourceKind,
  ResourceValidationScope,
} from './syncacademia.enums.js';

/** Persisted source metadata joined to an institutional resource or availability row. */
export interface PersistedAcademicSourceRecord {
  id: string;
  documentId: string | null;
  createdAt: Date;
}

/** Persisted active availability row belonging to an institutional resource. */
export interface PersistedResourceAvailabilityRecord {
  id: string;
  dayOfWeek: number;
  opensAt: Date;
  closesAt: Date;
  timeZone: string;
  validFrom: Date;
  validUntil: Date | null;
  extraordinaryWarning: boolean;
  status: string;
  source: PersistedAcademicSourceRecord | null;
}

/** Persisted institutional resource row with optional source and active availabilities. */
export interface PersistedInstitutionalResourceRecord {
  id: string;
  externalId?: string | null;
  resourceType: 'LIBRARY' | 'LABORATORY' | 'STUDY_ROOM';
  name: string;
  campus: string;
  location: string | null;
  capacity: number | null;
  capabilities: string[];
  conditions: string[];
  knownExceptions: unknown;
  requiresOnSiteConfirmation: boolean;
  version: number;
  sourceId: string | null;
  sourceTitle: string;
  validationScope: string;
  reviewedAt: Date;
  reviewedBy: string | null;
  validFrom: Date;
  validUntil: Date | null;
  status: string;
  createdAt: Date;
  source: PersistedAcademicSourceRecord | null;
  availability: PersistedResourceAvailabilityRecord[];
}

/** Decoded deterministic cursor pointing to the last returned resource row. */
export interface AcademicResourceCursorPosition {
  name: string;
  id: string;
}

/** Normalized filters passed to the institutional resource repository. */
export interface AcademicResourceQueryFilter {
  kind?: AcademicResourceKind;
  campus?: string;
  capability?: string;
  limit: number;
  after?: AcademicResourceCursorPosition;
}

/** Repository page result containing up to `limit` items and a pagination flag. */
export interface AcademicResourceRepositoryPage {
  items: PersistedInstitutionalResourceRecord[];
  hasMore: boolean;
}

/** Ordinary weekly availability window in America/Caracas local time. */
export interface AcademicResourceWeeklyWindow {
  dayOfWeek: number;
  startLocalTime: string;
  endLocalTime: string;
  timeZone: 'America/Caracas';
}

/** Known extraordinary schedule exception attached to a resource. */
export interface AcademicResourceKnownException {
  startAt: string;
  endAt: string;
  reason: string;
}

/** Source traceability metadata accompanying every institutional resource. */
export interface AcademicResourceSource {
  sourceId: string;
  title: string;
  documentId: string | null;
  version: number;
  reviewedAt: string;
  validFrom: string;
  validUntil: string | null;
  validationScope: ResourceValidationScope;
}

/** Public guidance-only institutional resource matching the SyncAcademia contract. */
export interface AcademicResourceItem {
  resourceId: string;
  kind: AcademicResourceKind;
  name: string;
  campus: string;
  location: string;
  capacity?: number;
  capabilities: string[];
  weeklyWindows: AcademicResourceWeeklyWindow[];
  conditions: string[];
  requiresOnSiteConfirmation: true;
  knownExceptions: AcademicResourceKnownException[];
  source: AcademicResourceSource;
}

/** Paginated response envelope returned by GET /api/v1/syncacademia/recursos. */
export interface AcademicResourceListResponse {
  data: {
    items: AcademicResourceItem[];
    page: {
      nextCursor: string | null;
    };
  };
  meta: {
    requestId: string;
    generatedAt: string;
    completeness: ResponseCompleteness;
    warnings: string[];
    missingFields: string[];
  };
}
