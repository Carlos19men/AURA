import { AcademicImportOperationStatus } from '@prisma/client';
import {
  ImportExecutionOutcome,
  ScheduleOperationResponseStatus,
} from './syncacademia.enums.js';

const ALLOWED_TRANSITIONS: Record<
  AcademicImportOperationStatus,
  readonly AcademicImportOperationStatus[]
> = {
  [AcademicImportOperationStatus.QUEUED]: [
    AcademicImportOperationStatus.PROCESSING,
    AcademicImportOperationStatus.FAILED,
  ],
  [AcademicImportOperationStatus.PROCESSING]: [
    AcademicImportOperationStatus.SUCCEEDED,
    AcademicImportOperationStatus.NEEDS_INPUT,
    AcademicImportOperationStatus.FAILED,
  ],
  [AcademicImportOperationStatus.NEEDS_INPUT]: [],
  [AcademicImportOperationStatus.SUCCEEDED]: [],
  [AcademicImportOperationStatus.FAILED]: [],
};

const TERMINAL_STATUSES: ReadonlySet<AcademicImportOperationStatus> = new Set([
  AcademicImportOperationStatus.NEEDS_INPUT,
  AcademicImportOperationStatus.SUCCEEDED,
  AcademicImportOperationStatus.FAILED,
]);

/** Checks whether a state transition between persisted statuses is allowed. */
export function canTransitionOperationStatus(
  from: AcademicImportOperationStatus,
  to: AcademicImportOperationStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/** Returns true when a persisted operation status is terminal. */
export function isTerminalOperationStatus(
  status: AcademicImportOperationStatus,
): boolean {
  return TERMINAL_STATUSES.has(status);
}

/** Maps a persisted Prisma operation status to the public contract status. */
export function mapPrismaStatusToPublicStatus(
  status: AcademicImportOperationStatus,
): ScheduleOperationResponseStatus {
  switch (status) {
    case AcademicImportOperationStatus.PROCESSING:
      return ScheduleOperationResponseStatus.PROCESSING;
    case AcademicImportOperationStatus.NEEDS_INPUT:
      return ScheduleOperationResponseStatus.NEEDS_INPUT;
    case AcademicImportOperationStatus.SUCCEEDED:
      return ScheduleOperationResponseStatus.SUCCEEDED;
    case AcademicImportOperationStatus.FAILED:
      return ScheduleOperationResponseStatus.FAILED;
    default:
      return ScheduleOperationResponseStatus.QUEUED;
  }
}

/** Maps an executor outcome to its persisted Prisma operation status. */
export function mapOutcomeToPrismaStatus(
  outcome: ImportExecutionOutcome,
): AcademicImportOperationStatus {
  switch (outcome) {
    case ImportExecutionOutcome.SUCCEEDED:
      return AcademicImportOperationStatus.SUCCEEDED;
    case ImportExecutionOutcome.NEEDS_INPUT:
      return AcademicImportOperationStatus.NEEDS_INPUT;
    case ImportExecutionOutcome.FAILED:
      return AcademicImportOperationStatus.FAILED;
  }
}

/** Confirms academic data strictly when processing finishes in SUCCEEDED. */
export function isOperationConfirmed(
  status: AcademicImportOperationStatus,
): boolean {
  return status === AcademicImportOperationStatus.SUCCEEDED;
}

/** Verifies whether an authenticated actor owns the queried operation. */
export function canActorReadOperation(
  actorId: string,
  ownerExternalId: string | null,
): boolean {
  return Boolean(ownerExternalId) && ownerExternalId === actorId;
}
