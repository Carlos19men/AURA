import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  MAX_HEADER_ID_LENGTH,
} from '../../common/constants/http.constants.js';
import { computeConfirmationParametersHash } from '../../common/confirmation/confirmation-parameters.hash.js';
import { CONFIRMATION_PARAMETERS_VERSION_V1 } from '../../common/confirmation/confirmation.constants.js';
import {
  AcademicReferenceErrorDetail,
} from '../academic-reference.constants.js';
import {
  buildAcademicReferenceWarnings,
  collectReferenceMissingFields,
  validateAcademicDateRecord,
  validateEvaluationRecord,
  type AcademicDateRecordInput,
  type EvaluationRecordInput,
  type ReferenceSourceInput,
} from '../domain/academic-reference.policy.js';
import { computeReferenceRequestHash } from '../domain/resource-catalog.policy.js';
import {
  AuthContextMode,
  ReferenceKind,
  ResourceValidationScope,
} from '../domain/syncacademia.enums.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import {
  IDEMPOTENCY_TTL_HOURS,
  MS_PER_HOUR,
  NEW_REFERENCE_VERSION,
  ResourceCatalogOperationId,
} from '../resource-catalog.constants.js';
import { ErrorCode } from '../syncacademia.constants.js';
import {
  ACADEMIC_REFERENCE_REPOSITORY_PORT,
  AcademicReferenceWriteStatus,
  type AcademicReferenceRepositoryPort,
  type AcademicReferenceVersionRecord,
  type PersistedReferenceSourceInput,
} from './ports/academic-reference-repository.port.js';
import type { AuthenticatedActor } from './ports/actor-context.port.js';
import {
  CONFIRMATION_VERIFIER_PORT,
  type ConfirmationVerifierPort,
} from './ports/confirmation-verifier.port.js';
import {
  DOCUMENT_STORAGE_PORT,
  type DocumentStoragePort,
} from './ports/document-storage.port.js';
import type {
  ReferenceRecordEnvelope,
  UpsertReferenceContext,
} from './resource-catalog.types.js';

/** Command accepted by `AcademicReferencesService` for evaluations. */
export interface UpsertEvaluationReferenceCommand {
  expectedVersion: number;
  kind: typeof ReferenceKind.EVALUATION;
  record: EvaluationRecordInput;
}

/** Command accepted by `AcademicReferencesService` for academic dates. */
export interface UpsertAcademicDateReferenceCommand {
  expectedVersion: number;
  kind: typeof ReferenceKind.ACADEMIC_DATE;
  record: AcademicDateRecordInput;
}

/** Discriminated command union handled by `AcademicReferencesService`. */
export type UpsertAcademicReferenceCommand =
  | UpsertEvaluationReferenceCommand
  | UpsertAcademicDateReferenceCommand;

/**
 * Application service managing administrative maintenance of academic
 * evaluations and calendar dates with optimistic concurrency, idempotency,
 * source backing verification, and CHAT-18 explicit confirmation checks.
 */
@Injectable()
export class AcademicReferencesService {
  constructor(
    @Inject(ACADEMIC_REFERENCE_REPOSITORY_PORT)
    private readonly repository: AcademicReferenceRepositoryPort,
    @Inject(CONFIRMATION_VERIFIER_PORT)
    private readonly confirmationVerifier: ConfirmationVerifierPort,
    @Inject(DOCUMENT_STORAGE_PORT)
    private readonly documentStorage: DocumentStoragePort,
  ) {}

  /** Creates or updates an evaluation or academic date reference. */
  async upsertReference(
    referenceId: string,
    command: UpsertAcademicReferenceCommand,
    actor: AuthenticatedActor,
    context: UpsertReferenceContext,
  ): Promise<ReferenceRecordEnvelope> {
    const idempotencyKey = this.requireHeader(
      context.idempotencyKey,
      AcademicReferenceErrorDetail.MISSING_IDEMPOTENCY_KEY,
    );
    const confirmationId = this.requireHeader(
      context.confirmationId,
      AcademicReferenceErrorDetail.MISSING_CONFIRMATION_ID,
    );

    const parametersHash = computeConfirmationParametersHash(
      { referenceId, ...command },
      CONFIRMATION_PARAMETERS_VERSION_V1,
    );
    const confirmationMode = await this.verifyConfirmationOrThrow({
      confirmationId,
      actorId: actor.actorId,
      parametersHash,
      idempotencyKey,
    });

    this.validateCommand(referenceId, command);
    await this.verifySourceBacking(command.record.source);

    const requestHash = computeReferenceRequestHash(referenceId, command);
    const replayed = await this.tryReplayIdempotency(
      idempotencyKey,
      { referenceId, actorId: actor.actorId, requestHash },
      { requestId: context.requestId, confirmationMode, command },
    );
    if (replayed) {
      return replayed;
    }

    const now = new Date();
    const persisted = await this.persistValidatedReference({
      referenceId,
      command,
      actorId: actor.actorId,
      correlationId: actor.correlationId,
      idempotencyKey,
      requestHash,
      now,
    });

    return this.buildEnvelope({
      referenceId,
      command,
      version: persisted.version,
      updatedAt: persisted.updatedAt,
      requestId: context.requestId,
      confirmationMode,
      now,
    });
  }

  private requireHeader(value: string | undefined, detail: string): string {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed || trimmed.length > MAX_HEADER_ID_LENGTH) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail,
      });
    }
    return trimmed;
  }

  private async verifyConfirmationOrThrow(params: {
    confirmationId: string;
    actorId: string;
    parametersHash: string;
    idempotencyKey: string;
  }): Promise<AuthContextMode> {
    const result = await this.confirmationVerifier.verifyConfirmation({
      confirmationId: params.confirmationId,
      actorId: params.actorId,
      operationId: ResourceCatalogOperationId.UPSERT_REFERENCE,
      parametersHash: params.parametersHash,
      parametersVersion: CONFIRMATION_PARAMETERS_VERSION_V1,
      idempotencyKey: params.idempotencyKey,
    });
    if (!result.verified) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.FORBIDDEN,
        code: ErrorCode.ACCESS_DENIED,
        detail: AcademicReferenceErrorDetail.INVALID_CONFIRMATION_ID,
      });
    }
    return result.mode;
  }

  private validateCommand(
    referenceId: string,
    command: UpsertAcademicReferenceCommand,
  ): void {
    const result =
      command.kind === ReferenceKind.EVALUATION
        ? validateEvaluationRecord(
            referenceId,
            command.expectedVersion,
            command.record,
          )
        : validateAcademicDateRecord(referenceId, command.record);

    if (!result.valid) {
      this.throwUnprocessable(result.detail);
    }
  }

  private async verifySourceBacking(
    source: ReferenceSourceInput,
  ): Promise<void> {
    if (
      source.validationScope !== ResourceValidationScope.INSTITUTIONAL_DOCUMENT
    ) {
      return;
    }

    const documentId = source.documentId?.trim();
    if (!documentId) {
      this.throwUnprocessable(
        AcademicReferenceErrorDetail.INSTITUTIONAL_DOCUMENT_REQUIRED,
      );
    }

    const descriptor =
      await this.documentStorage.getDocumentDescriptor(documentId);
    if (!descriptor) {
      this.throwUnprocessable(
        AcademicReferenceErrorDetail.INSTITUTIONAL_DOCUMENT_UNVERIFIED,
      );
    }
  }

  private async tryReplayIdempotency(
    idempotencyKey: string,
    expected: { referenceId: string; actorId: string; requestHash: string },
    ctx: {
      requestId: string;
      confirmationMode: AuthContextMode;
      command: UpsertAcademicReferenceCommand;
    },
  ): Promise<ReferenceRecordEnvelope | null> {
    const existing = await this.repository.findIdempotencyRecord(idempotencyKey);
    if (!existing) {
      return null;
    }

    const matches =
      existing.referenceId === expected.referenceId &&
      existing.actorId === expected.actorId &&
      existing.requestHash === expected.requestHash;
    if (!matches) {
      this.throwConflict(AcademicReferenceErrorDetail.IDEMPOTENCY_CONFLICT);
    }

    return this.buildEnvelope({
      referenceId: existing.referenceId,
      command: ctx.command,
      version: existing.responseVersion,
      updatedAt: existing.responseUpdatedAt,
      requestId: ctx.requestId,
      confirmationMode: ctx.confirmationMode,
      now: new Date(),
    });
  }

  private async persistValidatedReference(params: {
    referenceId: string;
    command: UpsertAcademicReferenceCommand;
    actorId: string;
    correlationId: string;
    idempotencyKey: string;
    requestHash: string;
    now: Date;
  }): Promise<{ version: number; updatedAt: Date }> {
    const { referenceId, command, actorId, idempotencyKey, requestHash, now } =
      params;

    const existing = await this.findExisting(referenceId, command.kind);
    if (command.expectedVersion === NEW_REFERENCE_VERSION && existing) {
      this.throwConflict(AcademicReferenceErrorDetail.REFERENCE_ALREADY_EXISTS);
    }
    if (command.expectedVersion > NEW_REFERENCE_VERSION && !existing) {
      this.throwNotFound();
    }
    if (existing && existing.version !== command.expectedVersion) {
      this.throwConflict(AcademicReferenceErrorDetail.VERSION_CONFLICT);
    }

    const sourceData = this.toPersistedSource(
      command.record.source,
      actorId,
      now,
    );
    const idempotencyExpiresAt = new Date(
      now.getTime() + IDEMPOTENCY_TTL_HOURS * MS_PER_HOUR,
    );

    const outcome =
      command.kind === ReferenceKind.EVALUATION
        ? await this.repository.upsertEvaluationReference({
            referenceId,
            expectedVersion: command.expectedVersion,
            nextVersion: command.expectedVersion + 1,
            subjectId: command.record.subjectId.trim(),
            courseOfferingId: command.record.courseOfferingId.trim(),
            periodId: command.record.periodId.trim(),
            title: command.record.title.trim(),
            dueAt: new Date(command.record.dueAt),
            kind: command.record.kind.trim(),
            weightPercent: command.record.weightPercent,
            state: command.record.state,
            ...sourceData,
            correlationId: params.correlationId,
            idempotencyKey,
            requestHash,
            idempotencyExpiresAt,
          })
        : await this.repository.upsertAcademicDateReference({
            referenceId,
            expectedVersion: command.expectedVersion,
            nextVersion: command.expectedVersion + 1,
            title: command.record.title.trim(),
            startAt: new Date(command.record.startAt),
            endAt: new Date(command.record.endAt),
            campus: command.record.campus.trim(),
            nonTeaching: command.record.nonTeaching,
            ...sourceData,
            correlationId: params.correlationId,
            idempotencyKey,
            requestHash,
            idempotencyExpiresAt,
          });

    if (outcome.status === AcademicReferenceWriteStatus.NOT_FOUND) {
      this.throwNotFound();
    }
    if (outcome.status === AcademicReferenceWriteStatus.CONFLICT) {
      this.throwConflict(AcademicReferenceErrorDetail.VERSION_CONFLICT);
    }

    return { version: outcome.version, updatedAt: outcome.updatedAt };
  }

  private findExisting(
    referenceId: string,
    kind: UpsertAcademicReferenceCommand['kind'],
  ): Promise<AcademicReferenceVersionRecord | null> {
    return kind === ReferenceKind.EVALUATION
      ? this.repository.findEvaluationByReferenceId(referenceId)
      : this.repository.findAcademicDateByReferenceId(referenceId);
  }

  private toPersistedSource(
    source: ReferenceSourceInput,
    actorId: string,
    now: Date,
  ): PersistedReferenceSourceInput {
    // reviewedAt and reviewedBy are always assigned from server context.
    return {
      sourceExternalId: source.sourceId.trim(),
      sourceTitle: source.title.trim(),
      sourceDocumentId: source.documentId?.trim() || null,
      sourceVersion: source.version,
      validationScope: source.validationScope,
      reviewedAt: now,
      reviewedBy: actorId,
      validFrom: source.validFrom,
      validUntil: source.validUntil,
    };
  }

  private buildEnvelope(params: {
    referenceId: string;
    command: UpsertAcademicReferenceCommand;
    version: number;
    updatedAt: Date;
    requestId: string;
    confirmationMode: AuthContextMode;
    now: Date;
  }): ReferenceRecordEnvelope {
    const { referenceId, command, version, updatedAt, requestId, now } = params;
    const { completeness, missingFields } = collectReferenceMissingFields(
      command.record.source,
      command.kind === ReferenceKind.EVALUATION
        ? { weightPercent: command.record.weightPercent }
        : {},
    );
    const warnings = buildAcademicReferenceWarnings(
      command.record.source,
      params.confirmationMode,
      now,
    );

    return {
      data: {
        referenceId,
        kind: command.kind,
        version,
        updatedAt: updatedAt.toISOString(),
      },
      meta: {
        requestId,
        generatedAt: now.toISOString(),
        completeness,
        warnings,
        missingFields,
      },
    };
  }

  private throwUnprocessable(detail: string): never {
    throw new SyncacademiaProblemException({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
      detail,
    });
  }

  private throwNotFound(): never {
    throw new SyncacademiaProblemException({
      status: HttpStatus.NOT_FOUND,
      code: ErrorCode.RESOURCE_NOT_FOUND,
      detail: AcademicReferenceErrorDetail.REFERENCE_NOT_FOUND,
    });
  }

  private throwConflict(detail: string): never {
    throw new SyncacademiaProblemException({
      status: HttpStatus.CONFLICT,
      code: ErrorCode.VERSION_OR_IDEMPOTENCY_CONFLICT,
      detail,
    });
  }
}
