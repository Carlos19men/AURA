import type {
  AcademicImportOperationStatus,
  AcademicPeriodStatus,
} from '@prisma/client';
import type { ConfirmedClassInput } from '../../domain/schedule-confirmation.policy.js';

/** Injection token for the SyncAcademia academic load persistence repository. */
export const ACADEMIC_LOAD_REPOSITORY_PORT = Symbol(
  'ACADEMIC_LOAD_REPOSITORY_PORT',
);

/** Outcome returned by an atomic schedule confirmation persistence transaction. */
export const AcademicLoadWriteStatus = {
  SAVED: 'saved',
  VERSION_CONFLICT: 'version_conflict',
  INVALID_OPERATION_STATE: 'invalid_operation_state',
  IDEMPOTENCY_CONFLICT: 'idempotency_conflict',
} as const;

export type AcademicLoadWriteStatus =
  (typeof AcademicLoadWriteStatus)[keyof typeof AcademicLoadWriteStatus];

/** Schedule import operation projection needed for draft review and confirmation. */
export interface ScheduleImportReviewRecord {
  id: string;
  status: AcademicImportOperationStatus;
  ownerId: string | null;
  ownerExternalId: string | null;
  periodId: string | null;
  periodExternalId: string | null;
  periodStartsAt: Date | null;
  periodEndsAt: Date | null;
  periodStatus: AcademicPeriodStatus | null;
  sourceId: string;
  sourceDocumentId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  completedAt: Date | null;
  confirmedLoadVersion: number | null;
}

/** Stored idempotency record returned when replaying a schedule confirmation. */
export interface ConfirmationIdempotencyRecord {
  idempotencyKey: string;
  importOperationId: string;
  actorId: string;
  requestHash: string;
  loadId: string;
  periodExternalId: string;
  responseVersion: number;
  responseConfirmedAt: Date;
  replacedPreviousVersion: number | null;
  expiresAt: Date;
}

/** Parameters required to confirm a schedule draft atomically. */
export interface ConfirmAcademicLoadInput {
  importOperationId: string;
  ownerId: string;
  periodId: string;
  periodExternalId: string;
  sourceId: string;
  expectedVersion: number;
  classes: readonly ConfirmedClassInput[];
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
  requestHash: string;
  confirmedAt: Date;
  idempotencyExpiresAt: Date;
}

/** Result returned after attempting an atomic academic load confirmation write. */
export type ConfirmAcademicLoadResult =
  | {
      status: typeof AcademicLoadWriteStatus.SAVED;
      loadId: string;
      periodId: string;
      version: number;
      confirmedAt: Date;
      replacedPreviousVersion: number | null;
    }
  | { status: typeof AcademicLoadWriteStatus.VERSION_CONFLICT }
  | { status: typeof AcademicLoadWriteStatus.INVALID_OPERATION_STATE }
  | { status: typeof AcademicLoadWriteStatus.IDEMPOTENCY_CONFLICT };

/** Repository port encapsulating schedule draft reads and versioned academic load writes. */
export interface AcademicLoadRepositoryPort {
  findScheduleImportById(
    importId: string,
  ): Promise<ScheduleImportReviewRecord | null>;

  findCurrentPeriodLoadVersion(
    ownerId: string,
    periodId: string,
  ): Promise<number>;

  findConfirmationIdempotencyRecord(
    idempotencyKey: string,
  ): Promise<ConfirmationIdempotencyRecord | null>;

  confirmAcademicLoad(
    input: ConfirmAcademicLoadInput,
  ): Promise<ConfirmAcademicLoadResult>;
}
