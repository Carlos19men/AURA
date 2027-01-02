import type {
  AcademicEvaluationState,
  ResourceValidationScope,
} from '../../domain/syncacademia.enums.js';
import type { ReferenceIdempotencyRecord } from './resource-catalog-repository.port.js';

/** Result statuses returned by transactional evaluation/date reference writes. */
export const AcademicReferenceWriteStatus = {
  SAVED: 'saved',
  CONFLICT: 'conflict',
  NOT_FOUND: 'not_found',
} as const;

export type AcademicReferenceWriteStatus =
  (typeof AcademicReferenceWriteStatus)[keyof typeof AcademicReferenceWriteStatus];

/** Current persisted version metadata for an evaluation or academic date. */
export interface AcademicReferenceVersionRecord {
  id: string;
  version: number;
}

/** Shared source and audit fields persisted with every reference record. */
export interface PersistedReferenceSourceInput {
  sourceExternalId: string;
  sourceTitle: string;
  sourceDocumentId: string | null;
  sourceVersion: number;
  validationScope: ResourceValidationScope;
  reviewedAt: Date;
  reviewedBy: string;
  validFrom: string;
  validUntil: string | null;
}

/** Transactional input to persist an evaluation reference and its idempotency record. */
export interface UpsertEvaluationPersistenceInput extends PersistedReferenceSourceInput {
  referenceId: string;
  expectedVersion: number;
  nextVersion: number;
  subjectId: string;
  courseOfferingId: string;
  periodId: string;
  title: string;
  dueAt: Date;
  kind: string;
  weightPercent: number | null;
  state: AcademicEvaluationState;
  correlationId: string;
  idempotencyKey: string;
  requestHash: string;
  idempotencyExpiresAt: Date;
}

/** Transactional input to persist an academic date reference and its idempotency record. */
export interface UpsertAcademicDatePersistenceInput extends PersistedReferenceSourceInput {
  referenceId: string;
  expectedVersion: number;
  nextVersion: number;
  title: string;
  startAt: Date;
  endAt: Date;
  campus: string;
  nonTeaching: boolean;
  correlationId: string;
  idempotencyKey: string;
  requestHash: string;
  idempotencyExpiresAt: Date;
}

/** Outcome of a conditional evaluation or academic date write. */
export type UpsertAcademicReferencePersistenceResult =
  | {
      status: typeof AcademicReferenceWriteStatus.SAVED;
      version: number;
      updatedAt: Date;
    }
  | { status: typeof AcademicReferenceWriteStatus.CONFLICT }
  | { status: typeof AcademicReferenceWriteStatus.NOT_FOUND };

/** Injection token for the evaluation/academic-date persistence port. */
export const ACADEMIC_REFERENCE_REPOSITORY_PORT = Symbol(
  'ACADEMIC_REFERENCE_REPOSITORY_PORT',
);

/** Persistence contract for administrative evaluation and academic date references. */
export interface AcademicReferenceRepositoryPort {
  findEvaluationByReferenceId(
    referenceId: string,
  ): Promise<AcademicReferenceVersionRecord | null>;
  findAcademicDateByReferenceId(
    referenceId: string,
  ): Promise<AcademicReferenceVersionRecord | null>;
  findIdempotencyRecord(
    idempotencyKey: string,
  ): Promise<ReferenceIdempotencyRecord | null>;
  upsertEvaluationReference(
    input: UpsertEvaluationPersistenceInput,
  ): Promise<UpsertAcademicReferencePersistenceResult>;
  upsertAcademicDateReference(
    input: UpsertAcademicDatePersistenceInput,
  ): Promise<UpsertAcademicReferencePersistenceResult>;
}
