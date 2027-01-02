import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  MAX_HEADER_ID_LENGTH,
  ResponseCompleteness,
} from '../../common/constants/http.constants.js';
import { computeConfirmationParametersHash } from '../../common/confirmation/confirmation-parameters.hash.js';
import { CONFIRMATION_PARAMETERS_VERSION_V1 } from '../../common/confirmation/confirmation.constants.js';
import {
  computeReferenceRequestHash,
  isResourceExpired,
  validateKnownExceptions,
  validateValidityRange,
  validateWeeklyWindows,
} from '../domain/resource-catalog.policy.js';
import {
  AuthContextMode,
  ReferenceKind,
  ResourceValidationScope,
} from '../domain/syncacademia.enums.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import {
  IDEMPOTENCY_TTL_HOURS,
  MIN_RESOURCE_CAPACITY,
  MS_PER_HOUR,
  NEW_REFERENCE_VERSION,
  ResourceCatalogErrorDetail,
  ResourceCatalogOperationId,
  ResourceCatalogWarning,
} from '../resource-catalog.constants.js';
import { ErrorCode } from '../syncacademia.constants.js';
import type { AuthenticatedActor } from './ports/actor-context.port.js';
import {
  CONFIRMATION_VERIFIER_PORT,
  type ConfirmationVerifierPort,
} from './ports/confirmation-verifier.port.js';
import {
  DOCUMENT_STORAGE_PORT,
  type DocumentStoragePort,
} from './ports/document-storage.port.js';
import {
  RESOURCE_CATALOG_REPOSITORY_PORT,
  ResourceWriteStatus,
  type ResourceCatalogRepositoryPort,
  type UpsertResourcePersistenceInput,
} from './ports/resource-catalog-repository.port.js';
import type {
  ReferenceRecordEnvelope,
  ResourceRecordPayload,
  UpsertReferenceContext,
  UpsertResourceReferenceCommand,
} from './resource-catalog.types.js';

interface PersistResourceParams {
  referenceId: string;
  command: UpsertResourceReferenceCommand;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
  requestHash: string;
  now: Date;
}

/**
 * Application service managing administrative maintenance of laboratories,
 * libraries, and study rooms.
 */
@Injectable()
export class ResourceCatalogService {
  constructor(
    @Inject(RESOURCE_CATALOG_REPOSITORY_PORT)
    private readonly repository: ResourceCatalogRepositoryPort,
    @Inject(CONFIRMATION_VERIFIER_PORT)
    private readonly confirmationVerifier: ConfirmationVerifierPort,
    @Inject(DOCUMENT_STORAGE_PORT)
    private readonly documentStorage: DocumentStoragePort,
  ) {}

  /** Creates or updates a resource reference under admin authorization and version control. */
  async upsertResourceReference(
    referenceId: string,
    command: UpsertResourceReferenceCommand,
    actor: AuthenticatedActor,
    context: UpsertReferenceContext,
  ): Promise<ReferenceRecordEnvelope> {
    const idempotencyKey = this.requireHeader(
      context.idempotencyKey,
      ResourceCatalogErrorDetail.MISSING_IDEMPOTENCY_KEY,
    );
    const confirmationId = this.requireHeader(
      context.confirmationId,
      ResourceCatalogErrorDetail.MISSING_CONFIRMATION_ID,
    );

    const parametersHash = computeConfirmationParametersHash(
      { referenceId, ...command },
      CONFIRMATION_PARAMETERS_VERSION_V1,
    );
    const confirmationMode = await this.verifyConfirmationOrThrow(
      confirmationId,
      actor.actorId,
      parametersHash,
      idempotencyKey,
    );
    this.validateUpsertCommand(referenceId, command);
    await this.verifySourceBacking(command.record);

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
    const persisted = await this.persistValidatedResource({
      referenceId,
      command,
      actorId: actor.actorId,
      correlationId: actor.correlationId,
      idempotencyKey,
      requestHash,
      now,
    });
    const warnings = this.buildWriteWarnings(
      command.record.source.validUntil,
      confirmationMode,
      now,
    );

    return {
      data: {
        referenceId,
        kind: ReferenceKind.RESOURCE,
        version: persisted.version,
        updatedAt: persisted.updatedAt.toISOString(),
      },
      meta: {
        requestId: context.requestId,
        generatedAt: now.toISOString(),
        completeness: ResponseCompleteness.COMPLETE,
        warnings,
        missingFields: [],
      },
    };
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

  private async verifyConfirmationOrThrow(
    confirmationId: string,
    actorId: string,
    parametersHash: string,
    idempotencyKey: string,
  ): Promise<AuthContextMode> {
    const result = await this.confirmationVerifier.verifyConfirmation({
      confirmationId,
      actorId,
      operationId: ResourceCatalogOperationId.UPSERT_REFERENCE,
      parametersHash,
      parametersVersion: CONFIRMATION_PARAMETERS_VERSION_V1,
      idempotencyKey,
    });
    if (!result.verified) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.FORBIDDEN,
        code: ErrorCode.ACCESS_DENIED,
        detail: ResourceCatalogErrorDetail.INVALID_CONFIRMATION_ID,
      });
    }
    return result.mode;
  }

  private validateUpsertCommand(
    referenceId: string,
    command: UpsertResourceReferenceCommand,
  ): void {
    if (command.kind !== ReferenceKind.RESOURCE) {
      this.throwUnprocessable(
        ResourceCatalogErrorDetail.UNSUPPORTED_REFERENCE_KIND,
      );
    }

    const { record } = command;
    if (record.resourceId !== referenceId) {
      this.throwUnprocessable(ResourceCatalogErrorDetail.REFERENCE_ID_MISMATCH);
    }

    if (record.requiresOnSiteConfirmation !== true) {
      this.throwUnprocessable(
        ResourceCatalogErrorDetail.ON_SITE_CONFIRMATION_REQUIRED,
      );
    }

    if (
      record.capacity !== undefined &&
      (!Number.isInteger(record.capacity) ||
        record.capacity < MIN_RESOURCE_CAPACITY)
    ) {
      this.throwUnprocessable(ResourceCatalogErrorDetail.INVALID_CAPACITY);
    }

    const windowCheck = validateWeeklyWindows(record.weeklyWindows);
    if (!windowCheck.valid) {
      this.throwUnprocessable(windowCheck.detail);
    }

    const validityCheck = validateValidityRange(
      record.source.validFrom,
      record.source.validUntil,
    );
    if (!validityCheck.valid) {
      this.throwUnprocessable(validityCheck.detail);
    }

    const exceptionsCheck = validateKnownExceptions(record.knownExceptions);
    if (!exceptionsCheck.valid) {
      this.throwUnprocessable(exceptionsCheck.detail);
    }
  }

  private async verifySourceBacking(record: ResourceRecordPayload): Promise<void> {
    if (record.source.validationScope !== ResourceValidationScope.INSTITUTIONAL_DOCUMENT) {
      return;
    }

    const documentId = record.source.documentId?.trim();
    if (!documentId) {
      this.throwUnprocessable(
        ResourceCatalogErrorDetail.INSTITUTIONAL_DOCUMENT_REQUIRED,
      );
    }

    const descriptor = await this.documentStorage.getDocumentDescriptor(documentId);
    if (!descriptor) {
      this.throwUnprocessable(
        ResourceCatalogErrorDetail.INSTITUTIONAL_DOCUMENT_UNVERIFIED,
      );
    }
  }

  private async tryReplayIdempotency(
    idempotencyKey: string,
    expected: { referenceId: string; actorId: string; requestHash: string },
    ctx: {
      requestId: string;
      confirmationMode: AuthContextMode;
      command: UpsertResourceReferenceCommand;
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
      throw new SyncacademiaProblemException({
        status: HttpStatus.CONFLICT,
        code: ErrorCode.VERSION_OR_IDEMPOTENCY_CONFLICT,
        detail: ResourceCatalogErrorDetail.IDEMPOTENCY_CONFLICT,
      });
    }

    const now = new Date();
    return {
      data: {
        referenceId: existing.referenceId,
        kind: ReferenceKind.RESOURCE,
        version: existing.responseVersion,
        updatedAt: existing.responseUpdatedAt.toISOString(),
      },
      meta: {
        requestId: ctx.requestId,
        generatedAt: now.toISOString(),
        completeness: ResponseCompleteness.COMPLETE,
        warnings: this.buildWriteWarnings(
          ctx.command.record.source.validUntil,
          ctx.confirmationMode,
          now,
        ),
        missingFields: [],
      },
    };
  }

  private async persistValidatedResource(
    params: PersistResourceParams,
  ): Promise<{ version: number; updatedAt: Date }> {
    const { referenceId, command } = params;
    const existing = await this.repository.findByReferenceId(referenceId);

    if (command.expectedVersion === NEW_REFERENCE_VERSION && existing) {
      this.throwConflict(ResourceCatalogErrorDetail.REFERENCE_ALREADY_EXISTS);
    }

    if (command.expectedVersion > NEW_REFERENCE_VERSION && !existing) {
      this.throwNotFound();
    }

    if (existing && existing.version !== command.expectedVersion) {
      this.throwConflict(ResourceCatalogErrorDetail.VERSION_CONFLICT);
    }

    const outcome = await this.repository.upsertResourceReference(
      this.toPersistenceInput(params),
    );
    if (outcome.status === ResourceWriteStatus.NOT_FOUND) {
      this.throwNotFound();
    }
    if (outcome.status === ResourceWriteStatus.CONFLICT) {
      this.throwConflict(ResourceCatalogErrorDetail.VERSION_CONFLICT);
    }

    return { version: outcome.version, updatedAt: outcome.updatedAt };
  }

  private toPersistenceInput(
    params: PersistResourceParams,
  ): UpsertResourcePersistenceInput {
    const { referenceId, command, actorId, idempotencyKey, requestHash, now } =
      params;
    const { record } = command;
    return {
      referenceId,
      expectedVersion: command.expectedVersion,
      nextVersion: command.expectedVersion + 1,
      kind: record.kind,
      name: record.name.trim(),
      campus: record.campus.trim(),
      location: record.location.trim(),
      capacity: record.capacity ?? null,
      capabilities: record.capabilities.map((item) => item.trim()),
      weeklyWindows: record.weeklyWindows,
      conditions: record.conditions.map((item) => item.trim()),
      knownExceptions: record.knownExceptions,
      sourceTitle: record.source.title.trim(),
      sourceDocumentId: record.source.documentId?.trim() || null,
      validationScope: record.source.validationScope,
      validFrom: record.source.validFrom,
      validUntil: record.source.validUntil,
      reviewedAt: now,
      reviewedBy: actorId,
      correlationId: params.correlationId,
      idempotencyKey,
      requestHash,
      idempotencyExpiresAt: new Date(
        now.getTime() + IDEMPOTENCY_TTL_HOURS * MS_PER_HOUR,
      ),
    };
  }

  private buildWriteWarnings(
    validUntil: string | null,
    confirmationMode: AuthContextMode,
    now: Date,
  ): string[] {
    const warnings: string[] = [ResourceCatalogWarning.EXTRAORDINARY_ACTIVITIES];
    if (isResourceExpired(validUntil, now)) {
      warnings.push(ResourceCatalogWarning.EXPIRED_REFERENCE_REGISTERED);
    }
    if (confirmationMode === AuthContextMode.LOCAL_DOUBLE) {
      warnings.push(ResourceCatalogWarning.LOCAL_CONFIRMATION_DOUBLE);
    }
    return warnings;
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
      detail: ResourceCatalogErrorDetail.REFERENCE_NOT_FOUND,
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
