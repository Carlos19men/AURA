import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import {
  isOperationConfirmed,
  mapPrismaStatusToPublicStatus,
} from '../domain/import-operation-state.js';
import { ImportJobChannel } from '../domain/syncacademia.enums.js';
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

  return {
    data: {
      operationId: operation.id,
      status: mapPrismaStatusToPublicStatus(operation.status),
      channel,
      progress,
      correlationId,
      confirmed,
      resultRefs,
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
