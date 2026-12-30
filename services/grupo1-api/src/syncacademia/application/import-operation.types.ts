import type { AcademicSourceType } from '@prisma/client';
import type { ResponseCompleteness } from '../../common/constants/http.constants.js';
import type { ImportDraftSummary } from '../domain/import-draft.types.js';
import type { ImportDraft } from '../domain/import-draft.types.js';
import type {
  ImportJobChannel,
  ScheduleOperationResponseStatus,
} from '../domain/syncacademia.enums.js';
import type { ImportResultRef } from './ports/import-job-executor.port.js';

/** Parameters supplied to schedule deferred execution of a queued operation. */
export interface ScheduleAsyncImportParams {
  operationId: string;
  channel: ImportJobChannel;
  correlationId: string;
  requestId: string;
  documentId: string | null;
  ownerExternalId?: string | null;
  periodId: string | null;
  sourceVersion: number;
  metadata?: Record<string, unknown> | null;
}

/** Source provenance metadata returned when querying an import operation. */
export interface OperationSourceSummary {
  sourceType: AcademicSourceType;
  documentId: string | null;
  version: number;
  certified: boolean;
  validFrom: string | null;
  validUntil: string | null;
}

/** Recoverable status payload returned by `GET /operaciones/:operationId`. */
export interface OperationStatusResult {
  data: {
    operationId: string;
    status: ScheduleOperationResponseStatus;
    channel: ImportJobChannel;
    progress: number;
    correlationId: string;
    confirmed: boolean;
    resultRefs: ImportResultRef[];
    draftSummary: ImportDraftSummary | null;
    draft?: ImportDraft;
    source: OperationSourceSummary;
    errorCode: string | null;
    errorMessage: string | null;
    createdAt: string;
    startedAt: string | null;
    completedAt: string | null;
  };
  meta: {
    requestId: string;
    generatedAt: string;
    completeness: ResponseCompleteness;
    warnings: string[];
    missingFields: string[];
  };
}
