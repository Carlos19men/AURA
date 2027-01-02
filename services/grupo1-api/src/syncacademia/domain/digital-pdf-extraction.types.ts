import type {
  ExtractedFieldStatus,
  ExtractionIssueCode,
  ExtractionIssueSeverity,
  PdfDocumentKind,
} from './syncacademia.enums.js';

/** Exact page and character locator linking an extracted field to its source. */
export interface FieldLocator {
  page: number;
  line: number;
  offset: number;
  length: number;
}

/** Field wrapper preserving provenance, confidence, and missing state. */
export interface ExtractedField<T> {
  value: T | null;
  status: ExtractedFieldStatus;
  confidence: number;
  locator: FieldLocator | null;
}

/** Raw text line recovered from a digital PDF content stream with locator. */
export interface DigitalPdfTextLine {
  page: number;
  line: number;
  offset: number;
  length: number;
  text: string;
  isIllegible: boolean;
}

/** Structured issue emitted for illegible, ambiguous, or missing draft items. */
export interface ExtractionIssue {
  code: ExtractionIssueCode;
  severity: ExtractionIssueSeverity;
  message: string;
  locator: FieldLocator | null;
}

/** Draft schedule entry produced without inventing absent values. */
export interface ExtractedClassDraft {
  subject: ExtractedField<string>;
  course: ExtractedField<string>;
  section: ExtractedField<string>;
  dayOfWeekIso: ExtractedField<number>;
  startTime: ExtractedField<string>;
  endTime: ExtractedField<string>;
  period: ExtractedField<string>;
  classroom: ExtractedField<string>;
  instructor: ExtractedField<string>;
  timezone: string;
  crossesMidnight: boolean;
}

/** Provenance metadata preserved alongside an extraction draft. */
export interface ExtractionSourceSummary {
  documentId: string;
  version: number;
  certified: false;
  pdfKind: PdfDocumentKind;
}

/** Complete non-confirmed draft produced by digital PDF class extraction. */
export interface DigitalPdfExtractionDraft {
  source: ExtractionSourceSummary;
  timezone: string;
  requiresOcr: boolean;
  confirmed: false;
  classes: ExtractedClassDraft[];
  issues: ExtractionIssue[];
  warnings: string[];
}
