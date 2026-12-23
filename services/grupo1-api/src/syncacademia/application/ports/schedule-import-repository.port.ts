import type {
  AcademicImportOperationStatus,
  AcademicPeriodStatus,
} from '@prisma/client';

/** Injection token for the SyncAcademia persistence repository port. */
export const SCHEDULE_IMPORT_REPOSITORY_PORT = Symbol(
  'SCHEDULE_IMPORT_REPOSITORY_PORT',
);

/** Academic period projection returned by persistence lookups. */
export interface AcademicPeriodRecord {
  id: string;
  externalId: string;
  name: string;
  status: AcademicPeriodStatus;
}

/** Existing import operation projection used for idempotency checks. */
export interface IdempotentImportOperationRecord {
  id: string;
  status: AcademicImportOperationStatus;
  periodId: string | null;
  purpose: string | null;
  declaredFormat: string | null;
  ownerExternalId: string | null;
  documentId: string | null;
}

/** Parameters required to atomically persist a queued schedule import. */
export interface CreateQueuedScheduleImportInput {
  actorId: string;
  actorDisplayName?: string;
  documentId: string;
  checksumSha256: string;
  periodId: string;
  purpose: string;
  declaredFormat: string;
  idempotencyKey?: string;
  requestId: string;
  sourceMetadata: Record<string, unknown>;
  operationMetadata: Record<string, unknown>;
}

/** Minimal record returned when a queued import operation is created. */
export interface CreatedImportOperationRecord {
  id: string;
  status: AcademicImportOperationStatus;
}

/**
 * Persistence port encapsulating SyncAcademia academic period and schedule
 * import operation queries.
 */
export interface ScheduleImportRepositoryPort {
  findAcademicPeriodByIdentifier(
    identifier: string,
  ): Promise<AcademicPeriodRecord | null>;

  findImportOperationByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<IdempotentImportOperationRecord | null>;

  createQueuedScheduleImport(
    input: CreateQueuedScheduleImportInput,
  ): Promise<CreatedImportOperationRecord>;
}
