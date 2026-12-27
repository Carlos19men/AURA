import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  MAX_HEADER_ID_LENGTH,
  ResponseCompleteness,
} from '../../common/constants/http.constants.js';
import {
  buildResourceListWarnings,
  computeReferenceRequestHash,
  isResourceExpired,
  isReviewStale,
  validateKnownExceptions,
  validateValidityRange,
  validateWeeklyWindows,
} from '../domain/resource-catalog.policy.js';
import {
  AuthContextMode,
  ReferenceKind,
  ValidationScope,
} from '../domain/syncacademia.enums.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import {
  CURSOR_ENCODING,
  DEFAULT_RESOURCES_LIMIT,
  IDEMPOTENCY_TTL_HOURS,
  MIN_RESOURCE_CAPACITY,
  MS_PER_HOUR,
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
  type ResourceCatalogRecord,
  type ResourceCatalogRepositoryPort,
} from './ports/resource-catalog-repository.port.js';
import type {
  ListResourcesQuery,
  ReferenceRecordEnvelope,
  ResourcePageEnvelope,
  ResourceRecordPayload,
  UpsertReferenceContext,
  UpsertResourceReferenceCommand,
} from './resource-catalog.types.js';

interface CursorPayload {
  externalId: string;
}

/**
 * Application service managing administrative maintenance and orientative
 * queries of laboratories, libraries, and study rooms.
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

    const confirmationMode = await this.verifyConfirmationOrThrow(
      confirmationId,
      actor.actorId,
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

  /** Lists currently valid orientative resources with warnings and cursor pagination. */
  async listResources(
    query: ListResourcesQuery,
    requestId: string,
  ): Promise<ResourcePageEnvelope> {
    const now = new Date();
    const limit = query.limit ?? DEFAULT_RESOURCES_LIMIT;
    const afterExternalId = query.cursor
      ? this.decodeCursor(query.cursor)
      : undefined;

    const result = await this.repository.listCurrentResources({
      kind: query.kind,
      campus: query.campus?.trim() || undefined,
      capability: query.capability?.trim() || undefined,
      limit,
      afterExternalId,
      referenceDate: now,
    });

    const items = result.items.map((record) => this.mapRecordToPayload(record));
    const hasStaleReview = result.items.some((record) =>
      isReviewStale(record.source.reviewedAt, now),
    );
    const lastItem = result.items[result.items.length - 1];
    const nextCursor =
      result.hasMore && lastItem ? this.encodeCursor(lastItem.externalId) : null;

    return {
      data: {
        items,
        page: { nextCursor },
      },
      meta: {
        requestId,
        generatedAt: now.toISOString(),
        completeness: ResponseCompleteness.COMPLETE,
        warnings: buildResourceListWarnings({
          excludedExpiredCount: result.excludedExpiredCount,
          hasStaleReview,
        }),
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
  ): Promise<AuthContextMode> {
    const result = await this.confirmationVerifier.verifyConfirmation({
      confirmationId,
      actorId,
      operationId: ResourceCatalogOperationId.UPSERT_REFERENCE,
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
    if (record.source.validationScope !== ValidationScope.INSTITUTIONAL_DOCUMENT) {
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

  private async persistValidatedResource(params: {
    referenceId: string;
    command: UpsertResourceReferenceCommand;
    actorId: string;
    idempotencyKey: string;
    requestHash: string;
    now: Date;
  }): Promise<{ version: number; updatedAt: Date }> {
    const { referenceId, command, actorId, idempotencyKey, requestHash, now } =
      params;
    const { record } = command;
    const existing = await this.repository.findByExternalId(referenceId);

    if (command.expectedVersion === 0 && existing) {
      this.throwConflict(ResourceCatalogErrorDetail.REFERENCE_ALREADY_EXISTS);
    }

    if (command.expectedVersion > 0 && !existing) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.NOT_FOUND,
        code: ErrorCode.RESOURCE_NOT_FOUND,
        detail: ResourceCatalogErrorDetail.REFERENCE_NOT_FOUND,
      });
    }

    if (existing && existing.version !== command.expectedVersion) {
      this.throwConflict(ResourceCatalogErrorDetail.VERSION_CONFLICT);
    }

    const outcome = await this.repository.upsertResourceReference({
      externalId: referenceId,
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
      idempotencyKey,
      requestHash,
      idempotencyExpiresAt: new Date(
        now.getTime() + IDEMPOTENCY_TTL_HOURS * MS_PER_HOUR,
      ),
    });

    if (outcome.status === 'not_found') {
      throw new SyncacademiaProblemException({
        status: HttpStatus.NOT_FOUND,
        code: ErrorCode.RESOURCE_NOT_FOUND,
        detail: ResourceCatalogErrorDetail.REFERENCE_NOT_FOUND,
      });
    }
    if (outcome.status === 'conflict') {
      this.throwConflict(ResourceCatalogErrorDetail.VERSION_CONFLICT);
    }

    return { version: outcome.version, updatedAt: outcome.updatedAt };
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

  private mapRecordToPayload(
    record: ResourceCatalogRecord,
  ): ResourceRecordPayload {
    const payload: ResourceRecordPayload = {
      resourceId: record.externalId,
      kind: record.kind,
      name: record.name,
      campus: record.campus,
      location: record.location,
      capabilities: record.capabilities,
      weeklyWindows: record.weeklyWindows,
      conditions: record.conditions,
      requiresOnSiteConfirmation: true,
      knownExceptions: record.knownExceptions,
      source: {
        sourceId: record.source.sourceId,
        title: record.source.title,
        documentId: record.source.documentId,
        version: record.source.version,
        reviewedAt: record.source.reviewedAt.toISOString(),
        validFrom: record.source.validFrom,
        validUntil: record.source.validUntil,
        validationScope: record.source.validationScope,
      },
    };

    if (record.capacity !== null) {
      payload.capacity = record.capacity;
    }

    return payload;
  }

  private encodeCursor(externalId: string): string {
    const payload: CursorPayload = { externalId };
    return Buffer.from(JSON.stringify(payload), 'utf8').toString(
      CURSOR_ENCODING,
    );
  }

  private decodeCursor(cursor: string): string {
    try {
      const raw = Buffer.from(cursor, CURSOR_ENCODING).toString('utf8');
      const parsed = JSON.parse(raw) as Partial<CursorPayload>;
      if (typeof parsed.externalId !== 'string' || !parsed.externalId.trim()) {
        throw new Error('invalid');
      }
      return parsed.externalId;
    } catch {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: ResourceCatalogErrorDetail.INVALID_CURSOR,
      });
    }
  }

  private throwUnprocessable(detail: string): never {
    throw new SyncacademiaProblemException({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
      detail,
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
