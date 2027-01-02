import type {
  ImportExecutionOutcome,
  ImportJobChannel,
} from '../../domain/syncacademia.enums.js';
import type { ImportDraft, ImportDraftSummary } from '../../domain/import-draft.types.js';

/** Injection token for the deferred SyncAcademia import job executor port. */
export const IMPORT_JOB_EXECUTOR_PORT = Symbol('IMPORT_JOB_EXECUTOR_PORT');

/** Reference to a confirmed academic output produced by an import job. */
export interface ImportResultRef {
  kind: string;
  id: string;
  version: number;
}

/** Input context delivered to the deferred import job executor. */
export interface ExecuteImportJobInput {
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

/** Structured outcome returned by an asynchronous import job executor. */
export interface ExecuteImportJobResult {
  outcome: ImportExecutionOutcome;
  resultRefs: ImportResultRef[];
  warnings: string[];
  missingFields: string[];
  draft?: ImportDraft;
  draftSummary?: ImportDraftSummary;
  errorCode?: string;
  errorMessage?: string;
}

/**
 * Port executing deferred SyncAcademia import jobs (PDF schedule extraction
 * and Canvas synchronization) without requiring an external broker in G1.
 */
export interface ImportJobExecutorPort {
  execute(input: ExecuteImportJobInput): Promise<ExecuteImportJobResult>;
}
