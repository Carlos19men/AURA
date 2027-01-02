import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AcademicImportOperationStatus } from '@prisma/client';
import { computeConfirmationParametersHash } from '../../common/confirmation/confirmation-parameters.hash.js';
import { CONFIRMATION_PARAMETERS_VERSION_V1 } from '../../common/confirmation/confirmation.constants.js';
import {
  MAX_HEADER_ID_LENGTH,
  ResponseCompleteness,
  UUID_V1_TO_V5_PATTERN,
} from '../../common/constants/http.constants.js';
import type { ImportDraft } from '../domain/import-draft.types.js';
import { canActorReadOperation } from '../domain/import-operation-state.js';
import { toIsoDateString } from '../domain/resource-catalog.policy.js';
import {
  computeScheduleConfirmationRequestHash,
  isImportDraftExpired,
  mapStoredDraftToContractDraft,
  normalizeConfirmedClasses,
  validateConfirmedClasses,
} from '../domain/schedule-confirmation.policy.js';
import { isPeriodOpenForScheduleImport } from '../domain/schedule-import.policy.js';
import {
  AuthContextMode,
  ConfirmationRejectionReason,
} from '../domain/syncacademia.enums.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import {
  CONFIRMATION_REJECTION_DETAIL,
  MIN_SCHEDULE_VERSION,
  SCHEDULE_IDEMPOTENCY_TTL_HOURS,
  SCHEDULE_MS_PER_HOUR,
  ScheduleConfirmationErrorDetail,
  ScheduleConfirmationOperationId,
  ScheduleConfirmationWarning,
} from '../schedule-confirmation.constants.js';
import { ErrorCode } from '../syncacademia.constants.js';
import {
  ACADEMIC_LOAD_REPOSITORY_PORT,
  AcademicLoadWriteStatus,
  type AcademicLoadRepositoryPort,
  type ConfirmationIdempotencyRecord,
  type ScheduleImportReviewRecord,
} from './ports/academic-load-repository.port.js';
import type { AuthenticatedActor } from './ports/actor-context.port.js';
import {
  CONFIRMATION_VERIFIER_PORT,
  type ConfirmationVerifierPort,
} from './ports/confirmation-verifier.port.js';
import type {
  AcademicLoadEnvelope,
  ConfirmScheduleCommand,
  ConfirmScheduleContext,
  ImportDraftEnvelope,
} from './schedule-confirmation.types.js';

interface ReplayCheckParams {
  idempotencyKey: string;
  importId: string;
  actorId: string;
  requestHash: string;
  requestId: string;
  confirmationMode: AuthContextMode;
}

/**
 * Application service allowing the owning student to inspect an extracted
 * schedule draft and explicitly confirm a corrected, versioned academic load.
 */
@Injectable()
export class ScheduleConfirmationService {
  constructor(
    @Inject(ACADEMIC_LOAD_REPOSITORY_PORT)
    private readonly repository: AcademicLoadRepositoryPort,
    @Inject(CONFIRMATION_VERIFIER_PORT)
    private readonly confirmationVerifier: ConfirmationVerifierPort,
  ) {}

  /** Reads the unconfirmed schedule draft owned by the authenticated actor without writing data. */
  async getImportDraft(
    importId: string,
    actor: AuthenticatedActor,
    requestId: string,
  ): Promise<ImportDraftEnvelope> {
    const normalizedId = this.requireValidImportId(importId);
    const record = await this.loadOwnedImport(normalizedId, actor.actorId);

    if (
      record.status === AcademicImportOperationStatus.QUEUED ||
      record.status === AcademicImportOperationStatus.PROCESSING
    ) {
      this.throwConflict(ScheduleConfirmationErrorDetail.DRAFT_NOT_READY);
    }

    if (record.status === AcademicImportOperationStatus.FAILED) {
      this.throwUnprocessable(ScheduleConfirmationErrorDetail.DRAFT_UNAVAILABLE);
    }

    const storedDraft = this.readStoredDraft(record.metadata?.draft);
    if (!storedDraft || !record.periodExternalId) {
      this.throwUnprocessable(ScheduleConfirmationErrorDetail.DRAFT_UNAVAILABLE);
    }

    const version = await this.resolveDraftVersion(record);
    const contractDraft = mapStoredDraftToContractDraft({
      importId: record.id,
      version,
      periodExternalId: record.periodExternalId,
      documentId: record.sourceDocumentId,
      periodStartsAt: record.periodStartsAt,
      periodEndsAt: record.periodEndsAt,
      draft: storedDraft,
    });
    const missingFields = this.readStringArray(record.metadata?.missingFields);
    const warnings = this.readStringArray(record.metadata?.warnings);

    return {
      data: contractDraft,
      meta: {
        requestId,
        generatedAt: new Date().toISOString(),
        completeness:
          missingFields.length > 0
            ? ResponseCompleteness.PARTIAL
            : ResponseCompleteness.COMPLETE,
        warnings,
        missingFields,
      },
    };
  }

  /** Confirms a corrected schedule draft as the active versioned academic load for its period. */
  async confirmScheduleImport(
    importId: string,
    command: ConfirmScheduleCommand,
    actor: AuthenticatedActor,
    context: ConfirmScheduleContext,
  ): Promise<AcademicLoadEnvelope> {
    const normalizedId = this.requireValidImportId(importId);
    const idempotencyKey = this.requireHeader(
      context.idempotencyKey,
      ScheduleConfirmationErrorDetail.MISSING_IDEMPOTENCY_KEY,
    );
    const confirmationId = this.requireHeader(
      context.confirmationId,
      ScheduleConfirmationErrorDetail.MISSING_CONFIRMATION_ID,
    );
    const parametersHash = computeConfirmationParametersHash(
      { importId: normalizedId, ...command },
      CONFIRMATION_PARAMETERS_VERSION_V1,
    );
    const confirmationMode = await this.verifyConfirmationOrThrow({
      confirmationId,
      actorId: actor.actorId,
      importId: normalizedId,
      parametersHash,
      idempotencyKey,
    });

    const record = await this.loadOwnedImport(normalizedId, actor.actorId);
    const periodContext = this.requireOpenPeriod(record);
    const validation = validateConfirmedClasses(command.classes, {
      startsOn: toIsoDateString(periodContext.startsAt),
      endsOn: toIsoDateString(periodContext.endsAt),
    });
    if (!validation.valid) {
      this.throwUnprocessable(validation.detail);
    }

    const normalizedClasses = normalizeConfirmedClasses(command.classes);
    const requestHash = computeScheduleConfirmationRequestHash(normalizedId, {
      expectedVersion: command.expectedVersion,
      classes: normalizedClasses,
    });

    const replayParams: ReplayCheckParams = {
      idempotencyKey,
      importId: normalizedId,
      actorId: actor.actorId,
      requestHash,
      requestId: context.requestId,
      confirmationMode,
    };
    const replayed = await this.tryReplayConfirmation(replayParams);
    if (replayed) {
      return replayed;
    }

    this.assertConfirmableImportState(record);

    const currentVersion = await this.repository.findCurrentPeriodLoadVersion(
      periodContext.ownerId,
      periodContext.periodId,
    );
    if (command.expectedVersion !== currentVersion + 1) {
      this.throwConflict(ScheduleConfirmationErrorDetail.VERSION_CONFLICT);
    }

    const confirmedAt = new Date();
    const outcome = await this.repository.confirmAcademicLoad({
      importOperationId: record.id,
      ownerId: periodContext.ownerId,
      periodId: periodContext.periodId,
      periodExternalId: periodContext.periodExternalId,
      sourceId: record.sourceId,
      expectedVersion: command.expectedVersion,
      classes: normalizedClasses,
      actorId: actor.actorId,
      correlationId: actor.correlationId,
      idempotencyKey,
      requestHash,
      confirmedAt,
      idempotencyExpiresAt: new Date(
        confirmedAt.getTime() + SCHEDULE_IDEMPOTENCY_TTL_HOURS * SCHEDULE_MS_PER_HOUR,
      ),
    });

    if (outcome.status === AcademicLoadWriteStatus.IDEMPOTENCY_CONFLICT) {
      const racedReplay = await this.tryReplayConfirmation(replayParams);
      if (racedReplay) {
        return racedReplay;
      }
      this.throwConflict(ScheduleConfirmationErrorDetail.IDEMPOTENCY_CONFLICT);
    }
    if (outcome.status === AcademicLoadWriteStatus.VERSION_CONFLICT) {
      this.throwConflict(ScheduleConfirmationErrorDetail.VERSION_CONFLICT);
    }
    if (outcome.status === AcademicLoadWriteStatus.INVALID_OPERATION_STATE) {
      this.throwConflict(ScheduleConfirmationErrorDetail.IMPORT_ALREADY_CONFIRMED);
    }

    return this.buildConfirmedEnvelope({
      loadId: outcome.loadId,
      periodId: outcome.periodId,
      version: outcome.version,
      confirmedAt: outcome.confirmedAt,
      replacedPreviousVersion: outcome.replacedPreviousVersion,
      requestId: context.requestId,
      confirmationMode,
    });
  }

  private requireValidImportId(importId: string): string {
    const normalized = importId.trim();
    if (!UUID_V1_TO_V5_PATTERN.test(normalized)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: ScheduleConfirmationErrorDetail.INVALID_IMPORT_ID,
      });
    }
    return normalized;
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
    importId: string;
    parametersHash: string;
    idempotencyKey: string;
  }): Promise<AuthContextMode> {
    const result = await this.confirmationVerifier.verifyConfirmation({
      confirmationId: params.confirmationId,
      actorId: params.actorId,
      operationId: ScheduleConfirmationOperationId.CONFIRM_SCHEDULE,
      resourceId: params.importId,
      parametersHash: params.parametersHash,
      parametersVersion: CONFIRMATION_PARAMETERS_VERSION_V1,
      idempotencyKey: params.idempotencyKey,
    });
    if (!result.verified) {
      const reason = this.asRejectionReason(result.reason);
      throw new SyncacademiaProblemException({
        status: HttpStatus.FORBIDDEN,
        code: ErrorCode.ACCESS_DENIED,
        detail: CONFIRMATION_REJECTION_DETAIL[reason],
      });
    }
    return result.mode;
  }

  private asRejectionReason(
    value: string | undefined,
  ): ConfirmationRejectionReason {
    if (value && value in CONFIRMATION_REJECTION_DETAIL) {
      return value as ConfirmationRejectionReason;
    }
    return ConfirmationRejectionReason.INVALID;
  }

  private async loadOwnedImport(
    importId: string,
    actorId: string,
  ): Promise<ScheduleImportReviewRecord> {
    const record = await this.repository.findScheduleImportById(importId);
    if (!record) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.NOT_FOUND,
        code: ErrorCode.RESOURCE_NOT_FOUND,
        detail: ScheduleConfirmationErrorDetail.IMPORT_NOT_FOUND,
      });
    }
    if (!canActorReadOperation(actorId, record.ownerExternalId)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.FORBIDDEN,
        code: ErrorCode.ACCESS_DENIED,
        detail: ScheduleConfirmationErrorDetail.IMPORT_OWNERSHIP_DENIED,
      });
    }
    return record;
  }

  private requireOpenPeriod(record: ScheduleImportReviewRecord): {
    ownerId: string;
    periodId: string;
    periodExternalId: string;
    startsAt: Date;
    endsAt: Date;
  } {
    const hasContext =
      record.ownerId !== null &&
      record.periodId !== null &&
      record.periodExternalId !== null &&
      record.periodStartsAt !== null &&
      record.periodEndsAt !== null &&
      record.periodStatus !== null;
    if (!hasContext) {
      this.throwUnprocessable(
        ScheduleConfirmationErrorDetail.MISSING_PERIOD_CONTEXT,
      );
    }
    if (!isPeriodOpenForScheduleImport(record.periodStatus!)) {
      this.throwUnprocessable(ScheduleConfirmationErrorDetail.PERIOD_NOT_OPEN);
    }
    return {
      ownerId: record.ownerId!,
      periodId: record.periodId!,
      periodExternalId: record.periodExternalId!,
      startsAt: record.periodStartsAt!,
      endsAt: record.periodEndsAt!,
    };
  }

  private assertConfirmableImportState(record: ScheduleImportReviewRecord): void {
    if (record.status === AcademicImportOperationStatus.SUCCEEDED) {
      this.throwConflict(
        ScheduleConfirmationErrorDetail.IMPORT_ALREADY_CONFIRMED,
      );
    }
    if (
      record.status === AcademicImportOperationStatus.QUEUED ||
      record.status === AcademicImportOperationStatus.PROCESSING
    ) {
      this.throwConflict(ScheduleConfirmationErrorDetail.DRAFT_NOT_READY);
    }
    if (record.status !== AcademicImportOperationStatus.NEEDS_INPUT) {
      this.throwUnprocessable(
        ScheduleConfirmationErrorDetail.IMPORT_NOT_CONFIRMABLE,
      );
    }

    const expired = isImportDraftExpired({
      explicitExpiresAt: record.metadata?.expiresAt,
      referenceDate: record.completedAt ?? record.createdAt,
    });
    if (expired) {
      this.throwUnprocessable(ScheduleConfirmationErrorDetail.IMPORT_EXPIRED);
    }
  }

  private async resolveDraftVersion(
    record: ScheduleImportReviewRecord,
  ): Promise<number> {
    if (
      record.status === AcademicImportOperationStatus.SUCCEEDED &&
      record.confirmedLoadVersion !== null
    ) {
      return record.confirmedLoadVersion;
    }
    if (!record.ownerId || !record.periodId) {
      return MIN_SCHEDULE_VERSION;
    }
    const current = await this.repository.findCurrentPeriodLoadVersion(
      record.ownerId,
      record.periodId,
    );
    return current + 1;
  }

  private async tryReplayConfirmation(
    params: ReplayCheckParams,
  ): Promise<AcademicLoadEnvelope | null> {
    const existing = await this.repository.findConfirmationIdempotencyRecord(
      params.idempotencyKey,
    );
    if (!existing) {
      return null;
    }

    if (!this.isMatchingReplay(existing, params)) {
      this.throwConflict(ScheduleConfirmationErrorDetail.IDEMPOTENCY_CONFLICT);
    }

    return this.buildConfirmedEnvelope({
      loadId: existing.loadId,
      periodId: existing.periodExternalId,
      version: existing.responseVersion,
      confirmedAt: existing.responseConfirmedAt,
      replacedPreviousVersion: existing.replacedPreviousVersion,
      requestId: params.requestId,
      confirmationMode: params.confirmationMode,
    });
  }

  private isMatchingReplay(
    existing: ConfirmationIdempotencyRecord,
    params: ReplayCheckParams,
  ): boolean {
    return (
      existing.actorId === params.actorId &&
      existing.importOperationId === params.importId &&
      existing.requestHash === params.requestHash
    );
  }

  private buildConfirmedEnvelope(params: {
    loadId: string;
    periodId: string;
    version: number;
    confirmedAt: Date;
    replacedPreviousVersion: number | null;
    requestId: string;
    confirmationMode: AuthContextMode;
  }): AcademicLoadEnvelope {
    const warnings: string[] = [];
    if (params.replacedPreviousVersion !== null) {
      warnings.push(ScheduleConfirmationWarning.PREVIOUS_LOAD_REPLACED);
    }
    if (params.confirmationMode === AuthContextMode.LOCAL_DOUBLE) {
      warnings.push(ScheduleConfirmationWarning.LOCAL_CONFIRMATION_DOUBLE);
    }

    return {
      data: {
        loadId: params.loadId,
        periodId: params.periodId,
        version: params.version,
        confirmedAt: params.confirmedAt.toISOString(),
      },
      meta: {
        requestId: params.requestId,
        generatedAt: new Date().toISOString(),
        completeness: ResponseCompleteness.COMPLETE,
        warnings,
        missingFields: [],
      },
    };
  }

  private readStoredDraft(value: unknown): ImportDraft | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }
    const candidate = value as Record<string, unknown>;
    const isValidShape =
      typeof candidate.draftId === 'string' &&
      Array.isArray(candidate.items) &&
      Array.isArray(candidate.issues);
    return isValidShape ? (value as ImportDraft) : null;
  }

  private readStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return value.filter((item): item is string => typeof item === 'string');
  }

  private throwConflict(detail: string): never {
    throw new SyncacademiaProblemException({
      status: HttpStatus.CONFLICT,
      code: ErrorCode.VERSION_OR_IDEMPOTENCY_CONFLICT,
      detail,
    });
  }

  private throwUnprocessable(detail: string): never {
    throw new SyncacademiaProblemException({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
      detail,
    });
  }
}
