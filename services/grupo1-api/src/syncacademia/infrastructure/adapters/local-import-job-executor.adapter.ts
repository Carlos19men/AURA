import { Inject, Injectable } from '@nestjs/common';
import { DigitalPdfExtractionService } from '../../application/digital-pdf-extraction.service.js';
import { ImportDraftService } from '../../application/import-draft.service.js';
import {
  DOCUMENT_STORAGE_PORT,
  type DocumentStoragePort,
} from '../../application/ports/document-storage.port.js';
import type {
  ExecuteImportJobInput,
  ExecuteImportJobResult,
  ImportJobExecutorPort,
} from '../../application/ports/import-job-executor.port.js';
import {
  ImportExecutionOutcome,
  ImportJobChannel,
} from '../../domain/syncacademia.enums.js';
import {
  IMPORT_AMBIGUOUS_INPUT_DETAIL,
  IMPORT_EXECUTION_ERROR_CODE,
  IMPORT_EXECUTION_ERROR_DETAIL,
  IMPORT_NEEDS_INPUT_WARNING,
  IMPORT_RESULT_KIND_CANVAS,
  IMPORT_RESULT_KIND_SCHEDULE,
  LOCAL_EXECUTOR_DOUBLE_WARNING,
  ScheduleStorageErrorCode,
  SYNTHETIC_RESULT_REF_PREFIX,
  SyncacademiaErrorDetail,
} from '../../syncacademia.constants.js';
import { ChatDocumentStorageError } from './chat-document-storage.adapter.js';

/** Handler signature used to customize local executor double outcomes in tests. */
export type LocalExecutorHandler = (
  input: ExecuteImportJobInput,
) => Promise<ExecuteImportJobResult> | ExecuteImportJobResult;

/**
 * Local executor: builds an unconfirmed PDF draft; Canvas remains a test double.
 * A real document storage adapter and OCR transport are separate integrations.
 */
@Injectable()
export class LocalImportJobExecutorAdapter implements ImportJobExecutorPort {
  private handler: LocalExecutorHandler | null = null;

  constructor(
    @Inject(DOCUMENT_STORAGE_PORT)
    private readonly documents: DocumentStoragePort,
    private readonly pdfExtraction: DigitalPdfExtractionService,
    private readonly drafts: ImportDraftService,
  ) {}

  /** Overrides execution behavior for deterministic unit/integration tests. */
  setHandler(handler: LocalExecutorHandler | null): void {
    this.handler = handler;
  }

  /** Restores the default PDF draft flow and synthetic Canvas behavior. */
  reset(): void {
    this.handler = null;
  }

  async execute(input: ExecuteImportJobInput): Promise<ExecuteImportJobResult> {
    if (this.handler) {
      return this.handler(input);
    }

    if (input.channel === ImportJobChannel.PDF_SCHEDULE) {
      let content: Buffer | null = null;
      if (input.documentId && this.documents.getDocumentContent) {
        try {
          content = await this.documents.getDocumentContent(
            input.documentId,
            input.ownerExternalId ?? undefined,
          );
        } catch (error) {
          if (error instanceof ChatDocumentStorageError) {
            return {
              outcome: ImportExecutionOutcome.FAILED,
              resultRefs: [],
              warnings: [],
              missingFields: [],
              errorCode: error.code,
              errorMessage: error.detail,
            };
          }
          throw error;
        }
      }
      if (!content || !input.documentId) {
        return {
          outcome: ImportExecutionOutcome.FAILED,
          resultRefs: [],
          warnings: [],
          missingFields: [],
          errorCode: ScheduleStorageErrorCode.DOCUMENT_CONTENT_UNAVAILABLE,
          errorMessage: SyncacademiaErrorDetail.DOCUMENT_CONTENT_UNAVAILABLE,
        };
      }

      const extraction = this.pdfExtraction.extractDraft({
        documentId: input.documentId,
        buffer: content,
        sourceVersion: input.sourceVersion,
        requestId: input.requestId,
      });
      const review = this.drafts.buildReviewDraft(extraction);
      return {
        // A parsed schedule remains a draft until the student confirms it.
        outcome: ImportExecutionOutcome.NEEDS_INPUT,
        resultRefs: [],
        warnings: review.draft.warnings,
        missingFields: review.summary.missingFields,
        draft: review.draft,
        draftSummary: review.summary,
        errorMessage: review.draft.requiresReview
          ? IMPORT_AMBIGUOUS_INPUT_DETAIL
          : 'Review and confirm the extracted schedule draft.',
      };
    }

    const resultKind =
      input.channel === ImportJobChannel.CANVAS_SYNC
        ? IMPORT_RESULT_KIND_CANVAS
        : IMPORT_RESULT_KIND_SCHEDULE;

    return {
      outcome: ImportExecutionOutcome.SUCCEEDED,
      resultRefs: [
        {
          kind: resultKind,
          id: `${SYNTHETIC_RESULT_REF_PREFIX}${input.operationId}`,
          version: input.sourceVersion,
        },
      ],
      warnings: [LOCAL_EXECUTOR_DOUBLE_WARNING],
      missingFields: [],
    };
  }

  /** Helper building a deterministic `needs_input` outcome for tests. */
  static buildNeedsInputResult(missingFields: string[]): ExecuteImportJobResult {
    return {
      outcome: ImportExecutionOutcome.NEEDS_INPUT,
      resultRefs: [],
      warnings: [LOCAL_EXECUTOR_DOUBLE_WARNING, IMPORT_NEEDS_INPUT_WARNING],
      missingFields,
      errorMessage: IMPORT_AMBIGUOUS_INPUT_DETAIL,
    };
  }

  /** Helper building a deterministic `failed` outcome for tests. */
  static buildFailedResult(): ExecuteImportJobResult {
    return {
      outcome: ImportExecutionOutcome.FAILED,
      resultRefs: [],
      warnings: [LOCAL_EXECUTOR_DOUBLE_WARNING],
      missingFields: [],
      errorCode: IMPORT_EXECUTION_ERROR_CODE,
      errorMessage: IMPORT_EXECUTION_ERROR_DETAIL,
    };
  }
}
