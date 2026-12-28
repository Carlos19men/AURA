import { Injectable, Logger } from '@nestjs/common';
import type { DigitalPdfExtractionDraft } from '../domain/digital-pdf-extraction.types.js';
import { extractDigitalPdfLines } from '../domain/digital-pdf-text-reader.js';
import { classifyPdfContentKind } from '../domain/pdf-validator.js';
import { parseScheduleLinesToDraft } from '../domain/schedule-draft-parser.js';
import {
  ExtractionIssueCode,
  ExtractionIssueSeverity,
  PdfDocumentKind,
} from '../domain/syncacademia.enums.js';
import {
  ACADEMIC_TIMEZONE,
  ExtractionIssueMessage,
  ExtractionLogEvent,
  INITIAL_SOURCE_VERSION,
  SCANNED_PDF_OCR_WARNING,
  UNVERIFIED_SOURCE_WARNING,
} from '../syncacademia.constants.js';

/** Input parameters for extracting class drafts from a validated PDF. */
export interface ExtractDigitalPdfParams {
  documentId: string;
  buffer: Buffer;
  sourceVersion?: number;
  requestId?: string;
}

/**
 * Decoupled application service extracting structured class drafts from
 * digital PDFs without running OCR or confirming academic records.
 */
@Injectable()
export class DigitalPdfExtractionService {
  private readonly logger = new Logger(DigitalPdfExtractionService.name);

  /**
   * Reads a validated digital PDF buffer and returns a non-confirmed draft
   * with per-field locators, missing-field honesty, and structured issues.
   */
  extractDraft(params: ExtractDigitalPdfParams): DigitalPdfExtractionDraft {
    const version = params.sourceVersion ?? INITIAL_SOURCE_VERSION;
    const pdfKind = classifyPdfContentKind(params.buffer);

    if (pdfKind === PdfDocumentKind.SCANNED) {
      this.logger.log(
        JSON.stringify({
          event: ExtractionLogEvent.OCR_REQUIRED,
          documentId: params.documentId,
          requestId: params.requestId ?? null,
          pdfKind,
        }),
      );

      return {
        source: {
          documentId: params.documentId,
          version,
          certified: false,
          pdfKind,
        },
        timezone: ACADEMIC_TIMEZONE,
        requiresOcr: true,
        confirmed: false,
        classes: [],
        issues: [
          {
            code: ExtractionIssueCode.OCR_REQUIRED_NOT_EXECUTED,
            severity: ExtractionIssueSeverity.WARNING,
            message: ExtractionIssueMessage.OCR_REQUIRED_NOT_EXECUTED,
            locator: null,
          },
        ],
        warnings: [UNVERIFIED_SOURCE_WARNING, SCANNED_PDF_OCR_WARNING],
      };
    }

    const lines = extractDigitalPdfLines(params.buffer);
    if (lines.length === 0) {
      return {
        source: {
          documentId: params.documentId,
          version,
          certified: false,
          pdfKind,
        },
        timezone: ACADEMIC_TIMEZONE,
        requiresOcr: false,
        confirmed: false,
        classes: [],
        issues: [
          {
            code: ExtractionIssueCode.NO_EXTRACTABLE_TEXT,
            severity: ExtractionIssueSeverity.WARNING,
            message: ExtractionIssueMessage.NO_EXTRACTABLE_TEXT,
            locator: null,
          },
        ],
        warnings: [UNVERIFIED_SOURCE_WARNING],
      };
    }

    const parsed = parseScheduleLinesToDraft(lines);

    this.logger.log(
      JSON.stringify({
        event: ExtractionLogEvent.COMPLETED,
        documentId: params.documentId,
        requestId: params.requestId ?? null,
        pdfKind,
        classCount: parsed.classes.length,
        issueCount: parsed.issues.length,
      }),
    );

    return {
      source: {
        documentId: params.documentId,
        version,
        certified: false,
        pdfKind,
      },
      timezone: ACADEMIC_TIMEZONE,
      requiresOcr: false,
      confirmed: false,
      classes: parsed.classes,
      issues: parsed.issues,
      warnings: [UNVERIFIED_SOURCE_WARNING],
    };
  }
}
