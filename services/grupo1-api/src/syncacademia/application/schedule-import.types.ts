import type {
  HealthStatus,
  ResponseCompleteness,
} from '../../common/constants/http.constants.js';
import type {
  PdfDocumentKind,
  ScheduleOperationResponseStatus,
  StorageMode,
} from '../domain/syncacademia.enums.js';
import type { SYNCACADEMIA_MODULE_NAME } from '../syncacademia.constants.js';
import type { AuthenticatedActor } from './ports/actor-context.port.js';
import type { StoredDocumentDescriptor } from './ports/document-storage.port.js';
import type { AcademicPeriodRecord } from './ports/schedule-import-repository.port.js';

/** Request correlation and optional idempotency metadata for schedule import. */
export interface ReceiveScheduleImportContext {
  requestId: string;
  idempotencyKey?: string;
}

/** Input payload required to queue an authorized schedule PDF import. */
export interface ScheduleImportCommand {
  documentId: string;
  periodId: string;
  purpose: string;
  declaredFormat: string;
  metadata?: Record<string, unknown>;
}

/** Standard `{ data, meta }` envelope returned when a schedule import is queued. */
export interface ScheduleImportAcceptedResult {
  data: {
    operationId: string;
    status: ScheduleOperationResponseStatus;
    statusUrl: string;
  };
  meta: {
    requestId: string;
    generatedAt: string;
    completeness: ResponseCompleteness;
    warnings: string[];
    missingFields: string[];
  };
}

/** Health response payload reported by the SyncAcademia module. */
export interface SyncacademiaHealthResponse {
  status: HealthStatus;
  service: string;
  module: typeof SYNCACADEMIA_MODULE_NAME;
}

export interface NormalizedScheduleImportInput {
  documentId: string;
  periodInput: string;
  purpose: string;
  declaredFormat: string;
  idempotencyKey?: string;
  declaredMetadata?: Record<string, unknown>;
}

export interface ResolvedDocumentContext {
  descriptor: StoredDocumentDescriptor;
  actualMimeType: string;
  pdfKind: PdfDocumentKind;
  requiresOcr: boolean;
  pageCount: number | null;
  certified: false;
}

export interface EnqueueScheduleImportParams {
  input: NormalizedScheduleImportInput;
  actor: AuthenticatedActor;
  context: ReceiveScheduleImportContext;
  document: ResolvedDocumentContext;
  period: AcademicPeriodRecord;
}

export interface BuildAcceptedEnvelopeParams {
  operationId: string;
  status: ScheduleOperationResponseStatus;
  requestId: string;
  storageMode: StorageMode;
  requiresOcr?: boolean;
}
