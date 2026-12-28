import type {
  PdfDocumentKind,
  PdfValidationRejectionReason,
} from './syncacademia.enums.js';

/** Limits applied when inspecting a PDF buffer without extracting text. */
export interface PdfValidationLimits {
  minPages: number;
  maxPages: number;
  allowScannedPdf: boolean;
}

/** Structured rejection returned when a PDF buffer fails validation. */
export interface PdfInspectionFailure {
  valid: false;
  reason: PdfValidationRejectionReason;
  pageCount: number | null;
}

/** Structured summary returned when a PDF buffer passes structural validation. */
export interface PdfInspectionSuccess {
  valid: true;
  pdfKind: PdfDocumentKind;
  requiresOcr: boolean;
  pageCount: number;
}

/** Result of a non-extracting structural PDF inspection. */
export type PdfInspectionResult = PdfInspectionSuccess | PdfInspectionFailure;
