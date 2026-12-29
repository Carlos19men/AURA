import {
  PDF_BUFFER_ENCODING,
  PDF_EOF_SCAN_TAIL_BYTES,
  PDF_FILE_EXTENSION,
  PdfStructureToken,
} from '../syncacademia.constants.js';
import type {
  PdfInspectionResult,
  PdfValidationLimits,
} from './pdf-validation.types.js';
import {
  PdfDocumentKind,
  PdfValidationRejectionReason,
} from './syncacademia.enums.js';

/** Checks whether the buffer starts with the standard `%PDF-` magic header. */
export function hasPdfMagicHeader(buffer: Buffer): boolean {
  const headerBytes = buffer.subarray(
    0,
    PdfStructureToken.HEADER_PREFIX.length,
  );
  return headerBytes.toString(PDF_BUFFER_ENCODING) === PdfStructureToken.HEADER_PREFIX;
}

/** Checks whether a file name or extension ends with `.pdf` (case-insensitive). */
export function hasPdfExtension(fileNameOrExtension: string): boolean {
  return fileNameOrExtension.trim().toLowerCase().endsWith(PDF_FILE_EXTENSION);
}

/**
 * Checks minimal PDF structure markers (`obj`, `endobj`, and trailing `%%EOF`)
 * to reject corrupt or truncated files without running full text extraction.
 */
export function hasValidPdfStructure(buffer: Buffer): boolean {
  if (!hasPdfMagicHeader(buffer)) {
    return false;
  }

  const tailStart = Math.max(0, buffer.length - PDF_EOF_SCAN_TAIL_BYTES);
  const tailText = buffer.subarray(tailStart).toString(PDF_BUFFER_ENCODING);
  if (!tailText.includes(PdfStructureToken.EOF_MARKER)) {
    return false;
  }

  const fullText = buffer.toString(PDF_BUFFER_ENCODING);
  const hasObjects =
    fullText.includes(PdfStructureToken.OBJ_MARKER) &&
    fullText.includes(PdfStructureToken.ENDOBJ_MARKER);
  return hasObjects;
}

/** Detects whether the PDF declares an `/Encrypt` dictionary entry. */
export function isEncryptedPdf(buffer: Buffer): boolean {
  const content = buffer.toString(PDF_BUFFER_ENCODING);
  return PdfStructureToken.ENCRYPT_KEY_PATTERN.test(content);
}

/** Counts `/Type /Page` entries (excluding `/Type /Pages`) inside a PDF buffer. */
export function countPdfPages(buffer: Buffer): number {
  const content = buffer.toString(PDF_BUFFER_ENCODING);
  const matches = content.match(PdfStructureToken.PAGE_TYPE_PATTERN);
  return matches ? matches.length : 0;
}

/**
 * Classifies a structurally valid PDF as digital or scanned without decoding
 * or extracting document text.
 */
export function classifyPdfContentKind(buffer: Buffer): PdfDocumentKind {
  const content = buffer.toString(PDF_BUFFER_ENCODING);
  const hasTextLayer =
    PdfStructureToken.TEXT_OPERATOR_PATTERN.test(content) ||
    PdfStructureToken.FONT_KEY_PATTERN.test(content);
  if (hasTextLayer) {
    return PdfDocumentKind.DIGITAL;
  }

  const hasImageLayer = PdfStructureToken.IMAGE_SUBTYPE_PATTERN.test(content);
  if (hasImageLayer) {
    return PdfDocumentKind.SCANNED;
  }

  return PdfDocumentKind.DIGITAL;
}

/**
 * Performs non-extracting structural validation on a PDF buffer and reports
 * whether it is digital or scanned (OCR candidate) or why it was rejected.
 */
export function inspectPdfBuffer(
  buffer: Buffer,
  limits: PdfValidationLimits,
): PdfInspectionResult {
  if (buffer.length === 0) {
    return {
      valid: false,
      reason: PdfValidationRejectionReason.EMPTY_DOCUMENT,
      pageCount: null,
    };
  }

  if (!hasPdfMagicHeader(buffer)) {
    return {
      valid: false,
      reason: PdfValidationRejectionReason.FAKE_PDF_SIGNATURE,
      pageCount: null,
    };
  }

  if (!hasValidPdfStructure(buffer)) {
    return {
      valid: false,
      reason: PdfValidationRejectionReason.CORRUPT_PDF_STRUCTURE,
      pageCount: null,
    };
  }

  if (isEncryptedPdf(buffer)) {
    return {
      valid: false,
      reason: PdfValidationRejectionReason.ENCRYPTED_PDF,
      pageCount: null,
    };
  }

  const pageCount = countPdfPages(buffer);
  if (pageCount < limits.minPages) {
    return {
      valid: false,
      reason: PdfValidationRejectionReason.INVALID_PAGE_COUNT,
      pageCount,
    };
  }

  if (pageCount > limits.maxPages) {
    return {
      valid: false,
      reason: PdfValidationRejectionReason.PAGE_LIMIT_EXCEEDED,
      pageCount,
    };
  }

  const pdfKind = classifyPdfContentKind(buffer);
  const isScanned = pdfKind === PdfDocumentKind.SCANNED;
  if (isScanned && !limits.allowScannedPdf) {
    return {
      valid: false,
      reason: PdfValidationRejectionReason.SCANNED_PDF_DISABLED,
      pageCount,
    };
  }

  return {
    valid: true,
    pdfKind,
    requiresOcr: isScanned,
    pageCount,
  };
}
