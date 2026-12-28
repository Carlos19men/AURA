import type {
  ExtractedClassDraft,
  ExtractionSourceSummary,
  FieldLocator,
} from './digital-pdf-extraction.types.js';
import type {
  DraftBlockingReason,
  DraftConflictType,
  ExtractionIssueSeverity,
  ImportDraftLifecycle,
} from './syncacademia.enums.js';

/** Explicit mapping from normalized subject name/course code to subjectId. */
export type SubjectResolutionMap = Readonly<Record<string, string>>;

/** Review issue attached to an ImportDraft without inferring missing data. */
export interface ImportDraftIssue {
  code: string;
  severity: ExtractionIssueSeverity;
  blocking: boolean;
  field: string | null;
  draftItemId: string | null;
  message: string;
  locator: FieldLocator | null;
}

/** Conflict detected between two class items in the same draft. */
export interface ImportDraftConflict {
  type: DraftConflictType;
  dayOfWeekIso: number;
  draftItemIds: readonly [string, string];
  message: string;
}

/** Single schedule class row inside an unconfirmed ImportDraft. */
export interface ImportDraftClassItem {
  draftItemId: string;
  subjectId: string | null;
  courseOfferingId: string | null;
  fields: ExtractedClassDraft;
  blockingReasons: DraftBlockingReason[];
  canConfirm: boolean;
}

/** Compact summary persisted in operation metadata and returned by Swagger. */
export interface ImportDraftSummary {
  draftId: string;
  lifecycle: ImportDraftLifecycle;
  canConfirm: boolean;
  requiresReview: boolean;
  itemCount: number;
  blockingCount: number;
  conflictCount: number;
  missingFields: string[];
}

/** Unconfirmed academic import draft exposing ambiguities and review blockers. */
export interface ImportDraft {
  draftId: string;
  lifecycle: ImportDraftLifecycle;
  source: ExtractionSourceSummary;
  timezone: string;
  confirmed: false;
  canConfirm: boolean;
  requiresReview: boolean;
  items: ImportDraftClassItem[];
  issues: ImportDraftIssue[];
  conflicts: ImportDraftConflict[];
  missingFields: string[];
  warnings: string[];
}
