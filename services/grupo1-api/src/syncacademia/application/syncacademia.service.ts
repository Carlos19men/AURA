import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  HealthStatus,
  MAX_HEADER_ID_LENGTH,
  ResponseCompleteness,
  UUID_V1_TO_V5_PATTERN,
} from '../../common/constants/http.constants.js';
import { isArbitraryUrlOrUnsafeReference } from '../domain/document-reference.js';
import {
  canActorReadOperation,
  isOperationConfirmed,
  mapPrismaStatusToPublicStatus,
} from '../domain/import-operation-state.js';
import {
  canActorAccessDocument,
  doesDocumentMatchAcademicPeriod,
  isMatchingIdempotentScheduleImport,
  isPeriodOpenForScheduleImport,
  isSupportedScheduleFormat,
  isSupportedSchedulePurpose,
  mapImportStatusToResponseStatus,
  type ScheduleImportCandidate,
} from '../domain/schedule-import.policy.js';
import {
  ImportJobChannel,
  PdfValidationRejectionReason,
  ScheduleOperationResponseStatus,
  StorageMode,
} from '../domain/syncacademia.enums.js';
import {
  SyncacademiaProblemException,
} from '../presentation/errors/syncacademia-problem.exception.js';
import {
  DEFAULT_SYNCACADEMIA_SERVICE_NAME,
  ErrorCode,
  INITIAL_SOURCE_VERSION,
  ImportProgress,
  LOCAL_STORAGE_DOUBLE_WARNING,
  PDF_FILE_EXTENSION,
  SCANNED_PDF_OCR_WARNING,
  SCHEDULE_SOURCE_ORIGIN,
  SYNCACADEMIA_MODULE_NAME,
  SYNCACADEMIA_OPERATIONS_BASE_PATH,
  SYNCACADEMIA_SERVICE_NAME_ENV,
  SyncacademiaErrorDetail,
  UNVERIFIED_SOURCE_WARNING,
} from '../syncacademia.constants.js';
import { ImportOperationRunnerService } from './import-operation-runner.service.js';
import type { OperationStatusResult } from './import-operation.types.js';
import { PdfValidationService } from './pdf-validation.service.js';
import type { AuthenticatedActor } from './ports/actor-context.port.js';
import {
  DOCUMENT_STORAGE_PORT,
  type DocumentStoragePort,
} from './ports/document-storage.port.js';
import type { ImportResultRef } from './ports/import-job-executor.port.js';
import {
  SCHEDULE_IMPORT_REPOSITORY_PORT,
  type AcademicPeriodRecord,
  type ImportOperationDetailRecord,
  type ScheduleImportRepositoryPort,
} from './ports/schedule-import-repository.port.js';

import type {
  ReceiveScheduleImportContext,
  ScheduleImportCommand,
  ScheduleImportAcceptedResult,
  SyncacademiaHealthResponse,
  NormalizedScheduleImportInput,
  ResolvedDocumentContext,
  EnqueueScheduleImportParams,
  BuildAcceptedEnvelopeParams,
} from './schedule-import.types.js';

export type {
  ReceiveScheduleImportContext,
  ScheduleImportCommand,
  ScheduleImportAcceptedResult,
  SyncacademiaHealthResponse,
} from './schedule-import.types.js';

/**
 * Application service coordinating SyncAcademia health reporting and validated
 * reception of PDF schedule import references.
 */
@Injectable()
export class SyncacademiaService {
  constructor(
    @Inject(SCHEDULE_IMPORT_REPOSITORY_PORT)
    private readonly repository: ScheduleImportRepositoryPort,
    @Inject(DOCUMENT_STORAGE_PORT)
    private readonly documentStorage: DocumentStoragePort,
    private readonly pdfValidationService: PdfValidationService,
    private readonly importOperationRunner: ImportOperationRunnerService,
  ) {}

  getHealth(): SyncacademiaHealthResponse {
    return {
      status: HealthStatus.OK,
      service:
        process.env[SYNCACADEMIA_SERVICE_NAME_ENV] ??
        DEFAULT_SYNCACADEMIA_SERVICE_NAME,
      module: SYNCACADEMIA_MODULE_NAME,
    };
  }

  /**
   * Validates actor ownership, document reference, academic period, purpose,
   * and PDF format, and persists the operation in QUEUED state without running
   * extraction yet.
   */
  async receiveScheduleImport(
    command: ScheduleImportCommand,
    actor: AuthenticatedActor,
    context: ReceiveScheduleImportContext,
  ): Promise<ScheduleImportAcceptedResult> {
    const input = this.normalizeAndValidateInput(command, context);
    const document = await this.resolveAuthorizedDocument(
      input,
      actor.actorId,
      context.requestId,
    );
    const period = await this.resolveEligiblePeriod(
      input.periodInput,
      document.descriptor.periodId,
    );

    if (input.idempotencyKey) {
      const replayed = await this.tryReplayIdempotentImport({
        idempotencyKey: input.idempotencyKey,
        requestId: context.requestId,
        storageMode: document.descriptor.storageMode,
        requiresOcr: document.requiresOcr,
        candidate: {
          actorId: actor.actorId,
          documentId: document.descriptor.documentId,
          periodId: period.id,
          purpose: input.purpose,
          declaredFormat: input.declaredFormat,
        },
      });
      if (replayed) {
        return replayed;
      }
    }

    const operation = await this.enqueueScheduleImport({
      input,
      actor,
      context,
      document,
      period,
    });

    this.importOperationRunner.scheduleJob({
      operationId: operation.id,
      channel: ImportJobChannel.PDF_SCHEDULE,
      correlationId: actor.correlationId,
      requestId: context.requestId,
      documentId: document.descriptor.documentId,
      periodId: period.externalId,
      sourceVersion: INITIAL_SOURCE_VERSION,
      metadata: {
        pdfKind: document.pdfKind,
        requiresOcr: document.requiresOcr,
        certified: document.certified,
      },
    });

    return this.buildAcceptedEnvelope({
      operationId: operation.id,
      status: ScheduleOperationResponseStatus.QUEUED,
      requestId: context.requestId,
      storageMode: document.descriptor.storageMode,
      requiresOcr: document.requiresOcr,
    });
  }

  /**
   * Retrieves the recoverable persisted status of an import operation owned
   * by the authenticated actor.
   */
  async getOperationStatus(
    operationId: string,
    actor: AuthenticatedActor,
    requestId: string,
  ): Promise<OperationStatusResult> {
    const normalizedId = operationId.trim();
    if (!UUID_V1_TO_V5_PATTERN.test(normalizedId)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: SyncacademiaErrorDetail.INVALID_OPERATION_ID,
      });
    }

    const operation = await this.repository.findImportOperationById(
      normalizedId,
    );
    if (!operation) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.NOT_FOUND,
        code: ErrorCode.RESOURCE_NOT_FOUND,
        detail: SyncacademiaErrorDetail.OPERATION_NOT_FOUND,
      });
    }

    if (!canActorReadOperation(actor.actorId, operation.ownerExternalId)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.FORBIDDEN,
        code: ErrorCode.ACCESS_DENIED,
        detail: SyncacademiaErrorDetail.OPERATION_OWNERSHIP_DENIED,
      });
    }

    return this.mapOperationToStatusResult(operation, requestId);
  }

  private normalizeAndValidateInput(
    command: ScheduleImportCommand,
    context: ReceiveScheduleImportContext,
  ): NormalizedScheduleImportInput {
    const documentId = command.documentId.trim();
    const periodInput = command.periodId.trim();
    const purpose = command.purpose.trim();
    const declaredFormat = command.declaredFormat.trim().toLowerCase();
    const idempotencyKey =
      typeof context.idempotencyKey === 'string'
        ? context.idempotencyKey.trim()
        : undefined;

    const hasInvalidIdempotencyKey =
      context.idempotencyKey !== undefined &&
      (!idempotencyKey || idempotencyKey.length > MAX_HEADER_ID_LENGTH);
    if (hasInvalidIdempotencyKey) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: SyncacademiaErrorDetail.INVALID_IDEMPOTENCY_KEY,
      });
    }

    if (isArbitraryUrlOrUnsafeReference(documentId)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: SyncacademiaErrorDetail.UNSAFE_DOCUMENT_REFERENCE,
      });
    }

    if (!isSupportedSchedulePurpose(purpose)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
        detail: SyncacademiaErrorDetail.UNSUPPORTED_PURPOSE,
      });
    }

    if (!isSupportedScheduleFormat(declaredFormat)) {
      this.pdfValidationService.logAndThrowRejection({
        status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        code: ErrorCode.UNSUPPORTED_FORMAT,
        detail: SyncacademiaErrorDetail.UNSUPPORTED_DECLARED_FORMAT,
        reason: PdfValidationRejectionReason.UNSUPPORTED_DECLARED_FORMAT,
        requestId: context.requestId,
      });
    }

    return {
      documentId,
      periodInput,
      purpose,
      declaredFormat,
      idempotencyKey,
      declaredMetadata: command.metadata,
    };
  }

  private async resolveAuthorizedDocument(
    input: NormalizedScheduleImportInput,
    actorId: string,
    requestId: string,
  ): Promise<ResolvedDocumentContext> {
    const descriptor = await this.documentStorage.getDocumentDescriptor(
      input.documentId,
    );
    if (!descriptor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.NOT_FOUND,
        code: ErrorCode.RESOURCE_NOT_FOUND,
        detail: SyncacademiaErrorDetail.DOCUMENT_NOT_FOUND,
      });
    }

    if (!canActorAccessDocument(actorId, descriptor)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.FORBIDDEN,
        code: ErrorCode.ACCESS_DENIED,
        detail: SyncacademiaErrorDetail.DOCUMENT_OWNERSHIP_DENIED,
      });
    }

    if (!descriptor.allowedPurposes.includes(input.purpose)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.FORBIDDEN,
        code: ErrorCode.ACCESS_DENIED,
        detail: SyncacademiaErrorDetail.DOCUMENT_PURPOSE_DENIED,
      });
    }

    const content = this.documentStorage.getDocumentContent
      ? await this.documentStorage.getDocumentContent(input.documentId)
      : null;

    const validated = this.pdfValidationService.validateSchedulePdf({
      descriptor,
      content,
      requestId,
    });

    return {
      descriptor,
      ...validated,
    };
  }

  private async resolveEligiblePeriod(
    periodInput: string,
    documentPeriodId: string | undefined,
  ): Promise<AcademicPeriodRecord> {
    const period =
      await this.repository.findAcademicPeriodByIdentifier(periodInput);
    if (!period) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.NOT_FOUND,
        code: ErrorCode.RESOURCE_NOT_FOUND,
        detail: SyncacademiaErrorDetail.ACADEMIC_PERIOD_NOT_FOUND,
      });
    }

    if (!isPeriodOpenForScheduleImport(period.status)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
        detail: SyncacademiaErrorDetail.ACADEMIC_PERIOD_INACTIVE,
      });
    }

    if (!doesDocumentMatchAcademicPeriod(documentPeriodId, period)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
        detail: SyncacademiaErrorDetail.DOCUMENT_PERIOD_MISMATCH,
      });
    }

    return period;
  }

  private async tryReplayIdempotentImport(params: {
    idempotencyKey: string;
    requestId: string;
    storageMode: StorageMode;
    requiresOcr: boolean;
    candidate: ScheduleImportCandidate;
  }): Promise<ScheduleImportAcceptedResult | null> {
    const existing = await this.repository.findImportOperationByIdempotencyKey(
      params.idempotencyKey,
    );
    if (!existing) {
      return null;
    }

    const isSamePayload = isMatchingIdempotentScheduleImport(
      existing,
      params.candidate,
    );
    if (!isSamePayload) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.CONFLICT,
        code: ErrorCode.VERSION_OR_IDEMPOTENCY_CONFLICT,
        detail: SyncacademiaErrorDetail.IDEMPOTENCY_KEY_CONFLICT,
      });
    }

    return this.buildAcceptedEnvelope({
      operationId: existing.id,
      status: mapImportStatusToResponseStatus(existing.status),
      requestId: params.requestId,
      storageMode: params.storageMode,
      requiresOcr: params.requiresOcr,
    });
  }

  private enqueueScheduleImport(params: EnqueueScheduleImportParams) {
    const { descriptor, actualMimeType, pdfKind, requiresOcr, pageCount, certified } =
      params.document;
    const { actor, context, input, period } = params;

    return this.repository.createQueuedScheduleImport({
      actorId: actor.actorId,
      actorDisplayName: actor.displayName,
      documentId: descriptor.documentId,
      checksumSha256: descriptor.checksumSha256,
      periodId: period.id,
      purpose: input.purpose,
      declaredFormat: input.declaredFormat,
      idempotencyKey: input.idempotencyKey,
      requestId: context.requestId,
      sourceMetadata: {
        origin: SCHEDULE_SOURCE_ORIGIN,
        certified,
        storageMode: descriptor.storageMode,
        authMode: actor.authMode,
        serviceId: actor.serviceId,
        correlationId: actor.correlationId,
        requestId: context.requestId,
        purpose: input.purpose,
        periodId: period.externalId,
        periodName: period.name,
        declaredFormat: input.declaredFormat,
        actualMimeType,
        extension: descriptor.extension ?? PDF_FILE_EXTENSION,
        fileName: descriptor.fileName,
        sizeBytes: descriptor.sizeBytes,
        pageCount: pageCount ?? descriptor.pageCount ?? null,
        pdfKind,
        requiresOcr,
        uploadedAt: descriptor.uploadedAt,
        documentMetadata: descriptor.metadata ?? null,
        declaredMetadata: input.declaredMetadata ?? null,
      },
      operationMetadata: {
        storageMode: descriptor.storageMode,
        authMode: actor.authMode,
        correlationId: actor.correlationId,
        channel: ImportJobChannel.PDF_SCHEDULE,
        progress: ImportProgress.QUEUED,
        confirmed: false,
        resultRefs: [],
        sourceVersion: INITIAL_SOURCE_VERSION,
        extractionStarted: false,
        pdfKind,
        requiresOcr,
        certified,
      },
    });
  }

  private mapOperationToStatusResult(
    operation: ImportOperationDetailRecord,
    requestId: string,
  ): OperationStatusResult {
    const metadata = operation.metadata ?? {};
    const sourceMetadata = operation.sourceMetadata ?? {};
    const confirmed = isOperationConfirmed(operation.status);
    const warnings = this.readStringArray(metadata.warnings);
    const missingFields = this.readStringArray(metadata.missingFields);
    const rawRefs = Array.isArray(metadata.resultRefs)
      ? (metadata.resultRefs as ImportResultRef[])
      : [];
    const progress =
      typeof metadata.progress === 'number'
        ? metadata.progress
        : ImportProgress.QUEUED;
    const channel =
      metadata.channel === ImportJobChannel.CANVAS_SYNC
        ? ImportJobChannel.CANVAS_SYNC
        : ImportJobChannel.PDF_SCHEDULE;
    const correlationId =
      typeof metadata.correlationId === 'string'
        ? metadata.correlationId
        : (operation.requestId ?? operation.id);
    const sourceVersion =
      typeof metadata.sourceVersion === 'number'
        ? metadata.sourceVersion
        : INITIAL_SOURCE_VERSION;

    return {
      data: {
        operationId: operation.id,
        status: mapPrismaStatusToPublicStatus(operation.status),
        channel,
        progress,
        correlationId,
        confirmed,
        resultRefs: confirmed ? rawRefs : [],
        source: {
          sourceType: operation.sourceType,
          documentId: operation.sourceDocumentId,
          version: sourceVersion,
          certified: Boolean(sourceMetadata.certified),
          validFrom: operation.periodStartsAt?.toISOString() ?? null,
          validUntil: operation.periodEndsAt?.toISOString() ?? null,
        },
        errorCode: operation.errorCode,
        errorMessage: operation.errorMessage,
        createdAt: operation.createdAt.toISOString(),
        startedAt: operation.startedAt?.toISOString() ?? null,
        completedAt: operation.completedAt?.toISOString() ?? null,
      },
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

  private readStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return value.filter((item): item is string => typeof item === 'string');
  }

  private buildAcceptedEnvelope(
    params: BuildAcceptedEnvelopeParams,
  ): ScheduleImportAcceptedResult {
    const warnings: string[] = [UNVERIFIED_SOURCE_WARNING];
    if (params.storageMode === StorageMode.LOCAL_DOUBLE) {
      warnings.unshift(LOCAL_STORAGE_DOUBLE_WARNING);
    }
    if (params.requiresOcr) {
      warnings.push(SCANNED_PDF_OCR_WARNING);
    }

    return {
      data: {
        operationId: params.operationId,
        status: params.status,
        statusUrl: `${SYNCACADEMIA_OPERATIONS_BASE_PATH}/${params.operationId}`,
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
}
