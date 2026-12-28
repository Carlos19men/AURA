import {
  classifyPdfContentKind,
  countPdfPages,
  hasPdfExtension,
  hasPdfMagicHeader,
  hasValidPdfStructure,
  inspectPdfBuffer,
  isEncryptedPdf,
} from './pdf-validator.js';
import {
  PdfDocumentKind,
  PdfValidationRejectionReason,
} from './syncacademia.enums.js';

function buildSyntheticDigitalPdf(pageCount = 1): Buffer {
  const pages = Array.from({ length: pageCount }, (_, index) => {
    const objId = 3 + index;
    return `${objId} 0 obj\n<< /Type /Page /Resources << /Font << /F1 1 0 R >> >> >>\nendobj`;
  }).join('\n');

  const content = [
    '%PDF-1.4',
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    `2 0 obj\n<< /Type /Pages /Count ${pageCount} >>\nendobj`,
    pages,
    '99 0 obj\n<< /Length 16 >>\nstream\nBT (Horario) Tj ET\nendstream\nendobj',
    '%%EOF',
  ].join('\n');
  return Buffer.from(content, 'latin1');
}

function buildSyntheticScannedPdf(pageCount = 1): Buffer {
  const pages = Array.from({ length: pageCount }, (_, index) => {
    const objId = 3 + index;
    return `${objId} 0 obj\n<< /Type /Page >>\nendobj`;
  }).join('\n');

  const content = [
    '%PDF-1.4',
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    `2 0 obj\n<< /Type /Pages /Count ${pageCount} >>\nendobj`,
    pages,
    '99 0 obj\n<< /Type /XObject /Subtype /Image /Width 100 /Height 100 >>\nendobj',
    '%%EOF',
  ].join('\n');
  return Buffer.from(content, 'latin1');
}

const DEFAULT_LIMITS = {
  minPages: 1,
  maxPages: 10,
  allowScannedPdf: true,
};

describe('pdf-validator', () => {
  it('should accept a valid digital PDF without marking OCR as required', () => {
    const buffer = buildSyntheticDigitalPdf(2);

    const result = inspectPdfBuffer(buffer, DEFAULT_LIMITS);

    expect(result).toEqual({
      valid: true,
      pdfKind: PdfDocumentKind.DIGITAL,
      requiresOcr: false,
      pageCount: 2,
    });
  });

  it('should accept a valid scanned PDF and flag OCR as required when allowed', () => {
    const buffer = buildSyntheticScannedPdf(1);

    const result = inspectPdfBuffer(buffer, DEFAULT_LIMITS);

    expect(result).toEqual({
      valid: true,
      pdfKind: PdfDocumentKind.SCANNED,
      requiresOcr: true,
      pageCount: 1,
    });
  });

  it('should reject a scanned PDF when allowScannedPdf is disabled', () => {
    const buffer = buildSyntheticScannedPdf(1);

    const result = inspectPdfBuffer(buffer, {
      ...DEFAULT_LIMITS,
      allowScannedPdf: false,
    });

    expect(result).toEqual({
      valid: false,
      reason: PdfValidationRejectionReason.SCANNED_PDF_DISABLED,
      pageCount: 1,
    });
  });

  it('should reject an empty buffer with EMPTY_DOCUMENT reason', () => {
    const result = inspectPdfBuffer(Buffer.alloc(0), DEFAULT_LIMITS);

    expect(result).toEqual({
      valid: false,
      reason: PdfValidationRejectionReason.EMPTY_DOCUMENT,
      pageCount: null,
    });
  });

  it('should reject non-PDF bytes masquerading as PDF with FAKE_PDF_SIGNATURE', () => {
    const fakePdf = Buffer.from('\x89PNG\r\n\x1a\nfake-image', 'latin1');

    expect(hasPdfMagicHeader(fakePdf)).toBe(false);
    expect(inspectPdfBuffer(fakePdf, DEFAULT_LIMITS)).toEqual({
      valid: false,
      reason: PdfValidationRejectionReason.FAKE_PDF_SIGNATURE,
      pageCount: null,
    });
  });

  it('should reject a truncated PDF missing EOF marker with CORRUPT_PDF_STRUCTURE', () => {
    const corrupt = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj');

    expect(hasValidPdfStructure(corrupt)).toBe(false);
    expect(inspectPdfBuffer(corrupt, DEFAULT_LIMITS)).toEqual({
      valid: false,
      reason: PdfValidationRejectionReason.CORRUPT_PDF_STRUCTURE,
      pageCount: null,
    });
  });

  it('should reject a password-protected PDF containing /Encrypt', () => {
    const encrypted = Buffer.from(
      [
        '%PDF-1.4',
        '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
        '2 0 obj\n<< /Type /Pages /Count 1 >>\nendobj',
        '3 0 obj\n<< /Type /Page >>\nendobj',
        'trailer\n<< /Encrypt 4 0 R >>',
        '%%EOF',
      ].join('\n'),
      'latin1',
    );

    expect(isEncryptedPdf(encrypted)).toBe(true);
    expect(inspectPdfBuffer(encrypted, DEFAULT_LIMITS)).toEqual({
      valid: false,
      reason: PdfValidationRejectionReason.ENCRYPTED_PDF,
      pageCount: null,
    });
  });

  it('should not falsely flag plain text mentioning /Encrypt as encrypted', () => {
    const textMention = Buffer.from(
      [
        '%PDF-1.4',
        '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
        '2 0 obj\n<< /Type /Pages /Count 1 >>\nendobj',
        '3 0 obj\n<< /Type /Page >>\nendobj',
        '4 0 obj\n<< /Length 30 >>\nstream\nBT (/Encrypt topic notes) Tj ET\nendstream\nendobj',
        '%%EOF',
      ].join('\n'),
      'latin1',
    );

    expect(isEncryptedPdf(textMention)).toBe(false);
    expect(inspectPdfBuffer(textMention, DEFAULT_LIMITS)).toEqual({
      valid: true,
      pdfKind: PdfDocumentKind.DIGITAL,
      requiresOcr: false,
      pageCount: 1,
    });
  });

  it('should reject PDFs exceeding maxPages with PAGE_LIMIT_EXCEEDED', () => {
    const buffer = buildSyntheticDigitalPdf(12);

    expect(countPdfPages(buffer)).toBe(12);
    expect(inspectPdfBuffer(buffer, DEFAULT_LIMITS)).toEqual({
      valid: false,
      reason: PdfValidationRejectionReason.PAGE_LIMIT_EXCEEDED,
      pageCount: 12,
    });
  });

  it('should reject PDFs below minPages with INVALID_PAGE_COUNT', () => {
    const noPages = Buffer.from(
      '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF',
      'latin1',
    );

    expect(inspectPdfBuffer(noPages, DEFAULT_LIMITS)).toEqual({
      valid: false,
      reason: PdfValidationRejectionReason.INVALID_PAGE_COUNT,
      pageCount: 0,
    });
  });

  it('should validate PDF extensions case-insensitively and classify content kind', () => {
    expect(hasPdfExtension('HORARIO.PDF')).toBe(true);
    expect(hasPdfExtension('.pdf')).toBe(true);
    expect(hasPdfExtension('horario.png')).toBe(false);
    expect(classifyPdfContentKind(buildSyntheticDigitalPdf(1))).toBe(
      PdfDocumentKind.DIGITAL,
    );
    expect(classifyPdfContentKind(buildSyntheticScannedPdf(1))).toBe(
      PdfDocumentKind.SCANNED,
    );
  });
});
