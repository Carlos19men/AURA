import {
  AcademicImportOperationStatus,
  AcademicPeriodStatus,
} from '@prisma/client';
import {
  SYNCACADEMIA_ALLOWED_SCHEDULE_FORMATS,
  SYNCACADEMIA_SCHEDULE_IMPORT_PURPOSES,
} from '../syncacademia.constants.js';
import {
  ScheduleOperationResponseStatus,
  type ScheduleImportPurpose,
} from './syncacademia.enums.js';

/** Minimal document ownership and authorization projection for access checks. */
export interface DocumentAuthorizationTarget {
  ownerExternalId: string;
  authorizedActorIds?: readonly string[];
  allowedPurposes: readonly string[];
}

/** Academic period identity fields used when matching document metadata. */
export interface AcademicPeriodIdentity {
  id: string;
  externalId: string;
  name: string;
  status: AcademicPeriodStatus;
}

/** Snapshot of an existing idempotent import operation stored in persistence. */
export interface ExistingScheduleImportSnapshot {
  ownerExternalId: string | null;
  documentId: string | null;
  periodId: string | null;
  purpose: string | null;
  declaredFormat: string | null;
}

/** Normalized candidate parameters of an incoming schedule import request. */
export interface ScheduleImportCandidate {
  actorId: string;
  documentId: string;
  periodId: string;
  purpose: string;
  declaredFormat: string;
}

/** Checks whether the declared purpose is supported for schedule imports. */
export function isSupportedSchedulePurpose(
  purpose: string,
): purpose is ScheduleImportPurpose {
  return (SYNCACADEMIA_SCHEDULE_IMPORT_PURPOSES as readonly string[]).includes(
    purpose,
  );
}

/** Checks whether the declared MIME format is supported for schedule imports. */
export function isSupportedScheduleFormat(declaredFormat: string): boolean {
  return (SYNCACADEMIA_ALLOWED_SCHEDULE_FORMATS as readonly string[]).includes(
    declaredFormat,
  );
}

/** Checks whether an authenticated actor owns or is explicitly granted a document. */
export function canActorAccessDocument(
  actorId: string,
  target: DocumentAuthorizationTarget,
): boolean {
  const isOwner = target.ownerExternalId === actorId;
  const isExplicitlyAuthorized =
    target.authorizedActorIds?.includes(actorId) ?? false;
  return isOwner || isExplicitlyAuthorized;
}

/** Checks whether an academic period is open to receive new schedule imports. */
export function isPeriodOpenForScheduleImport(
  status: AcademicPeriodStatus,
): boolean {
  const isInactive =
    status === AcademicPeriodStatus.CLOSED ||
    status === AcademicPeriodStatus.ARCHIVED;
  return !isInactive;
}

/** Checks whether optional document period metadata aligns with the target period. */
export function doesDocumentMatchAcademicPeriod(
  documentPeriodId: string | undefined,
  period: AcademicPeriodIdentity,
): boolean {
  if (!documentPeriodId) {
    return true;
  }
  const validIdentifiers = [period.externalId, period.name, period.id];
  return validIdentifiers.includes(documentPeriodId);
}

/** Checks whether an incoming request matches a previously stored idempotent import. */
export function isMatchingIdempotentScheduleImport(
  existing: ExistingScheduleImportSnapshot,
  candidate: ScheduleImportCandidate,
): boolean {
  return (
    existing.ownerExternalId === candidate.actorId &&
    existing.documentId === candidate.documentId &&
    existing.periodId === candidate.periodId &&
    existing.purpose === candidate.purpose &&
    existing.declaredFormat === candidate.declaredFormat
  );
}

/** Maps a persisted operation status to the accepted response status contract. */
export function mapImportStatusToResponseStatus(
  status: AcademicImportOperationStatus,
): ScheduleOperationResponseStatus {
  if (status === AcademicImportOperationStatus.PROCESSING) {
    return ScheduleOperationResponseStatus.PROCESSING;
  }
  return ScheduleOperationResponseStatus.QUEUED;
}
