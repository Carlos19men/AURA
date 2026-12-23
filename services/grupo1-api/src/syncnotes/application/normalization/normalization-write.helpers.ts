import type { Logger } from '@nestjs/common';
import {
  SyncnotesCorrelationPrefix,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesPipelineStatus,
  UNKNOWN_ERROR_MESSAGE,
} from '../../syncnotes.constants.js';
import type { NormalizationRepository } from '../../infrastructure/persistence/normalization.repository.js';
import type {
  ContentNormalizationErrorCode,
  MaterialNormalizationResult,
  RawContentNormalizationResult,
} from '../../domain/content-normalization.types.js';
import { safePublishSyncnotesEvent } from '../../infrastructure/domain-event-publisher.service.js';
import type { SyncnotesDomainEventPublisher } from '../../domain/domain-events.types.js';
import { resolveSyncnotesCorrelationId } from '../../domain/domain-events.utils.js';
import type { SyncnotesClock } from '../../infrastructure/syncnotes.config.js';
import type { LoadedMaterialRecord } from './normalization-types.js';
import { sanitizeNormalizationErrorMessage } from './normalization-validation.helpers.js';
import {
  buildFailedNormalizationResult,
  enrichNormalizedFragments,
  mapPersistedNormalizedFragments,
} from './normalization-mapping.helpers.js';
import { buildSucceededNormalizationResult } from './normalization-orchestration.helpers.js';

/** Persists normalized fragments, marks operation succeeded, and publishes domain event. */
export async function persistNormalizedFragments(params: {
  repository: NormalizationRepository;
  eventPublisher: SyncnotesDomainEventPublisher;
  clock: SyncnotesClock;
  logger: Logger;
  material: LoadedMaterialRecord;
  rawNorm: RawContentNormalizationResult;
  newVersionId: string;
  newVersionNumber: number;
  operationId: string;
  sourceVersionId: string | null;
  sourceVersionNumber: number | null;
  documentId: string | null;
  explicitIdempotencyKey: string | null;
  correlationId?: string;
}): Promise<MaterialNormalizationResult> {
  const {
    repository,
    eventPublisher,
    clock,
    logger,
    material,
    rawNorm,
    newVersionId,
    newVersionNumber,
    operationId,
    sourceVersionId,
    sourceVersionNumber,
    documentId,
    explicitIdempotencyKey,
    correlationId,
  } = params;

  try {
    const enrichedFragments = enrichNormalizedFragments(rawNorm.fragments, {
      material,
      versionId: newVersionId,
      versionNumber: newVersionNumber,
      sourceVersionId,
      sourceVersionNumber,
      documentId,
    });

    const updatedVersion = await repository.markVersionReadyWithBlocks(
      newVersionId,
      enrichedFragments.map((fragment) => ({
        ordinal: fragment.ordinal,
        blockType: fragment.blockType,
        text: fragment.text,
        sourceLocator: fragment.sourceLocator,
      })),
    );

    const completedAt = clock.now();
    await repository.markOperationSucceeded(operationId, completedAt);

    await safePublishSyncnotesEvent(
      () =>
        eventPublisher.publishMaterialIndexed({
          materialId: material.id,
          resourceVersion: updatedVersion.versionNumber,
          ownerId: material.ownerId,
          operationId,
          correlationId: resolveSyncnotesCorrelationId(
            correlationId,
            `${SyncnotesCorrelationPrefix.DEFAULT}${operationId}`,
          ),
          occurredAt: completedAt,
        }),
      logger,
      `content normalization completion for material ${material.id} v${updatedVersion.versionNumber}`,
    );

    const persistedFragments = mapPersistedNormalizedFragments(
      updatedVersion.blocks,
      enrichedFragments,
      {
        materialId: material.id,
        versionNumber: updatedVersion.versionNumber,
        sourceVersionId,
        sourceVersionNumber,
      },
    );

    return buildSucceededNormalizationResult({
      material,
      rawNorm,
      versionId: updatedVersion.id,
      versionNumber: updatedVersion.versionNumber,
      sourceVersionId,
      sourceVersionNumber,
      operationId,
      documentId,
      persistedFragments,
    });
  } catch (persistError) {
    const errorMessage = sanitizeNormalizationErrorMessage(
      persistError instanceof Error && persistError.message.trim().length > 0
        ? persistError.message
        : SyncnotesErrorMessage.NORMALIZATION_PERSIST_FAILED,
    );
    await markNormalizationFailed({
      repository,
      logger,
      versionId: newVersionId,
      operationId,
      errorCode: SyncnotesErrorCode.NORMALIZATION_FAILED,
      errorMessage,
      clearIdempotencyKey: explicitIdempotencyKey === null,
    });

    return buildFailedNormalizationResult({
      status: SyncnotesPipelineStatus.FAILED,
      material,
      rawNorm,
      versionId: newVersionId,
      versionNumber: newVersionNumber,
      sourceVersionId,
      sourceVersionNumber,
      operationId,
      documentId,
      errorCode: SyncnotesErrorCode.NORMALIZATION_FAILED,
      errorMessage,
      normalizedCharCount: 0,
      requiresReview: false,
    });
  }
}

/** Marks a normalization version and operation as failed without throwing. */
export async function markNormalizationFailed(params: {
  repository: NormalizationRepository;
  logger: Logger;
  versionId: string;
  operationId: string;
  errorCode: ContentNormalizationErrorCode;
  errorMessage: string;
  clearIdempotencyKey: boolean;
}): Promise<void> {
  const {
    repository,
    logger,
    versionId,
    operationId,
    errorCode,
    errorMessage,
    clearIdempotencyKey,
  } = params;
  try {
    await repository.markVersionFailed(versionId);
    await repository.markOperationFailed({
      operationId,
      errorCode,
      errorMessage,
      clearIdempotencyKey,
    });
  } catch (persistError) {
    logger.error(
      `Failed to persist FAILED normalization state for operation ${operationId}: ${
        persistError instanceof Error
          ? persistError.message
          : UNKNOWN_ERROR_MESSAGE
      }`,
    );
  }
}

/** Best-effort cleanup for an empty version created during a concurrent race. */
export async function safeDeleteEmptyVersion(
  repository: NormalizationRepository,
  versionId: string,
): Promise<void> {
  try {
    await repository.deleteVersion(versionId);
  } catch {
    // Best-effort cleanup after concurrent race
  }
}
