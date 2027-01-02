import { Injectable, Logger } from '@nestjs/common';
import type { DigitalPdfExtractionDraft } from '../domain/digital-pdf-extraction.types.js';
import {
  buildImportDraft,
  summarizeImportDraft,
  type BuildImportDraftOptions,
} from '../domain/import-draft.builder.js';
import type {
  ImportDraft,
  ImportDraftSummary,
} from '../domain/import-draft.types.js';
import { ScheduleOperationResponseStatus } from '../domain/syncacademia.enums.js';
import { DraftLogEvent } from '../syncacademia.constants.js';

/** Result returned by `ImportDraftService` without publishing confirmed data. */
export interface BuildReviewDraftResult {
  draft: ImportDraft;
  summary: ImportDraftSummary;
  recommendedOperationStatus: ScheduleOperationResponseStatus | null;
  canPublishConfirmed: false;
}

/**
 * Application service transforming digital PDF extraction output into an
 * unconfirmed ImportDraft that surfaces ambiguities, missing fields, and
 * conflicts for human review before any academic confirmation.
 */
@Injectable()
export class ImportDraftService {
  private readonly logger = new Logger(ImportDraftService.name);

  /**
   * Builds a reviewable ImportDraft and logs only non-sensitive summary counts.
   */
  buildReviewDraft(
    extraction: DigitalPdfExtractionDraft,
    options: BuildImportDraftOptions = {},
  ): BuildReviewDraftResult {
    const draft = buildImportDraft(extraction, options);
    const summary = summarizeImportDraft(draft);
    const recommendedOperationStatus = draft.requiresReview
      ? ScheduleOperationResponseStatus.NEEDS_INPUT
      : null;

    this.logger.log(
      JSON.stringify({
        event: DraftLogEvent.BUILT,
        draftId: summary.draftId,
        lifecycle: summary.lifecycle,
        itemCount: summary.itemCount,
        blockingCount: summary.blockingCount,
        conflictCount: summary.conflictCount,
        canConfirm: summary.canConfirm,
        requiresReview: summary.requiresReview,
      }),
    );

    return {
      draft,
      summary,
      recommendedOperationStatus,
      canPublishConfirmed: false,
    };
  }
}
