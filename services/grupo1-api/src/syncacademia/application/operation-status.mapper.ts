import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import {
  isOperationConfirmed,
  mapPrismaStatusToPublicStatus,
} from '../domain/import-operation-state.js';
import type { ImportDraft, ImportDraftSummary } from '../domain/import-draft.types.js';
import {
  ImportDraftLifecycle,
  ImportJobChannel,
} from '../domain/syncacademia.enums.js';
import {
  INITIAL_SOURCE_VERSION,
  ImportProgress,
} from '../syncacademia.constants.js';
import type { OperationStatusResult } from './import-operation.types.js';
import type { ImportResultRef } from './ports/import-job-executor.port.js';
import type { ImportOperationDetailRecord } from './ports/schedule-import-repository.port.js';

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

function isValidResultRef(value: unknown): value is ImportResultRef {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.kind === 'string' &&
    typeof candidate.id === 'string' &&
    typeof candidate.version === 'number' &&
    Number.isFinite(candidate.version)
  );
}

function readResultRefs(value: unknown): ImportResultRef[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(isValidResultRef);
}

function readDraftSummary(value: unknown): ImportDraftSummary | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const isValidLifecycle =
    candidate.lifecycle === ImportDraftLifecycle.NEEDS_INPUT ||
    candidate.lifecycle === ImportDraftLifecycle.DRAFT_READY;
  const hasValidHeader =
    typeof candidate.draftId === 'string' &&
    isValidLifecycle &&
    typeof candidate.canConfirm === 'boolean' &&
    typeof candidate.requiresReview === 'boolean';
  if (!hasValidHeader) {
    return null;
  }

  return {
    draftId: candidate.draftId as string,
    lifecycle: candidate.lifecycle as ImportDraftLifecycle,
    canConfirm: candidate.canConfirm as boolean,
    requiresReview: candidate.requiresReview as boolean,
    itemCount: typeof candidate.itemCount === 'number' ? candidate.itemCount : 0,
    blockingCount:
      typeof candidate.blockingCount === 'number' ? candidate.blockingCount : 0,
    conflictCount:
      typeof candidate.conflictCount === 'number' ? candidate.conflictCount : 0,
    missingFields: readStringArray(candidate.missingFields),
  };
}

function readDraft(value: unknown): ImportDraft | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.draftId !== 'string' ||
    candidate.confirmed !== false ||
    !Array.isArray(candidate.items) ||
    !Array.isArray(candidate.issues) ||
    !Array.isArray(candidate.conflicts)
  ) return null;
  return value as ImportDraft;
}

/** Merges warning lists while preserving order and removing duplicates. */
export function mergeWarnings(
  existing: readonly string[],
  incoming: readonly string[],
): string[] {
  return [...new Set([...existing, ...incoming])];
}

/** Maps a persisted operation record into the public OpenAPI response shape. */
export function mapOperationToStatusResult(
  operation: ImportOperationDetailRecord,
  requestId: string,
): OperationStatusResult {
  const metadata = operation.metadata ?? {};
  const sourceMetadata = operation.sourceMetadata ?? {};
  const confirmed = isOperationConfirmed(operation.status);
  const warnings = readStringArray(metadata.warnings);
  const missingFields = readStringArray(metadata.missingFields);
  const resultRefs = confirmed ? readResultRefs(metadata.resultRefs) : [];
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
  const draft = readDraft(metadata.draft);

  return {
    data: {
      operationId: operation.id,
      status: mapPrismaStatusToPublicStatus(operation.status),
      channel,
      progress,
      correlationId,
      confirmed,
      resultRefs,
      draftSummary: readDraftSummary(metadata.draftSummary),
      ...(draft ? { draft } : {}),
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
