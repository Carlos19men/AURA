import type {
  AcademicImportOperationStatus,
  AcademicImportOperationType,
  AcademicPeriodStatus,
  AcademicSourceType,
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

/** Full recoverable import operation projection returned by status queries. */
export interface ImportOperationDetailRecord {
  id: string;
  status: AcademicImportOperationStatus;
  operationType: AcademicImportOperationType;
  purpose: string | null;
  declaredFormat: string | null;
  requestId: string | null;
  ownerExternalId: string | null;
  periodExternalId: string | null;
  periodName: string | null;
  periodStartsAt: Date | null;
  periodEndsAt: Date | null;
  sourceType: AcademicSourceType;
  sourceDocumentId: string | null;
  sourceMetadata: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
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

/** Parameters used when transitioning an operation to PROCESSING. */
export interface MarkOperationProcessingInput {
  operationId: string;
  startedAt: Date;
  progress: number;
  metadataPatch: Record<string, unknown>;
}

/** Parameters used when persisting intermediate progress on an operation. */
export interface UpdateOperationProgressInput {
  operationId: string;
  progress: number;
  metadataPatch: Record<string, unknown>;
}

/** Parameters used when persisting a terminal import operation outcome. */
export interface CompleteImportOperationInput {
  operationId: string;
  status: AcademicImportOperationStatus;
  completedAt: Date;
  metadataPatch: Record<string, unknown>;
  errorCode?: string | null;
  errorMessage?: string | null;
}

/**
 * Persistence port encapsulating SyncAcademia academic period and import
 * operation queries and state transitions.
 */
export interface ScheduleImportRepositoryPort {
  findAcademicPeriodByIdentifier(
    identifier: string,
  ): Promise<AcademicPeriodRecord | null>;

  findImportOperationByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<IdempotentImportOperationRecord | null>;

  findImportOperationById(
    operationId: string,
  ): Promise<ImportOperationDetailRecord | null>;

  findInterruptedImportOperations(): Promise<ImportOperationDetailRecord[]>;

  createQueuedScheduleImport(
    input: CreateQueuedScheduleImportInput,
  ): Promise<CreatedImportOperationRecord>;

  markOperationProcessing(
    input: MarkOperationProcessingInput,
  ): Promise<ImportOperationDetailRecord>;

  updateOperationProgress(
    input: UpdateOperationProgressInput,
  ): Promise<ImportOperationDetailRecord>;

  completeOperation(
    input: CompleteImportOperationInput,
  ): Promise<ImportOperationDetailRecord>;
}
