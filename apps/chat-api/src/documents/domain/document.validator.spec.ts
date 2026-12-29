import { HttpStatus } from '@nestjs/common';
import {
  AllowedDocumentExtension,
  AllowedDocumentMediaType,
  DEFAULT_DOCUMENT_PURPOSE,
  DocumentDomainError,
  DocumentErrorCode,
  DocumentPurpose,
} from '../documents.constants.js';
import {
  buildSafeContentDisposition,
  parseDocumentPurpose,
  toPublicStoredDocument,
  validateDocumentFilename,
  validateUploadedDocument,
} from './document.validator.js';

const PDF_BYTES = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from('body content')]);
const XLSX_BYTES = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from('xlsx zip payload'),
]);

describe('document.validator', () => {
  describe('parseDocumentPurpose', () => {
    it('should default to study when omitted or blank', () => {
      expect(parseDocumentPurpose(undefined)).toBe(DEFAULT_DOCUMENT_PURPOSE);
      expect(parseDocumentPurpose(null)).toBe(DEFAULT_DOCUMENT_PURPOSE);
      expect(parseDocumentPurpose('')).toBe(DEFAULT_DOCUMENT_PURPOSE);
      expect(parseDocumentPurpose('   ')).toBe(DEFAULT_DOCUMENT_PURPOSE);
    });

    it('should accept every allowed purpose and trim whitespace', () => {
      for (const purpose of Object.values(DocumentPurpose)) {
        expect(parseDocumentPurpose(`  ${purpose}  `)).toBe(purpose);
      }
    });

    it('should reject unsupported purposes with 400 DOCUMENT_INVALID_PURPOSE', () => {
      for (const invalid of ['other', 'admin_upload', 123, 'STUDY']) {
        try {
          parseDocumentPurpose(invalid);
          expect.unreachable('Expected parseDocumentPurpose to throw');
        } catch (error) {
          expect(error).toBeInstanceOf(DocumentDomainError);
          expect((error as DocumentDomainError).httpStatus).toBe(HttpStatus.BAD_REQUEST);
          expect((error as DocumentDomainError).code).toBe(
            DocumentErrorCode.DOCUMENT_INVALID_PURPOSE,
          );
        }
      }
    });
  });

  describe('validateDocumentFilename', () => {
    it('should accept safe PDF and XLSX filenames including spaces and accents', () => {
      expect(validateDocumentFilename('Horario 2026-1 (Cálculo).PDF')).toEqual({
        originalName: 'Horario 2026-1 (Cálculo).PDF',
        extension: '.pdf',
      });
      expect(validateDocumentFilename('  notas_finales.xlsx  ')).toEqual({
        originalName: 'notas_finales.xlsx',
        extension: '.xlsx',
      });
    });

    it('should reject path traversal, separators, control chars, HTML chars, and oversized names', () => {
      const invalidNames = [
        '',
        '   ',
        '../secret.pdf',
        '..\\secret.pdf',
        'subdir/notes.pdf',
        'subdir\\notes.pdf',
        'C:notes.pdf',
        'notes\u0000.pdf',
        'notes\r\n.pdf',
        '<script>alert(1)</script>.pdf',
        `${'a'.repeat(252)}.pdf`,
      ];

      for (const badName of invalidNames) {
        try {
          validateDocumentFilename(badName);
          expect.unreachable(`Expected filename "${badName}" to fail`);
        } catch (error) {
          expect(error).toBeInstanceOf(DocumentDomainError);
          expect((error as DocumentDomainError).httpStatus).toBe(HttpStatus.BAD_REQUEST);
          expect((error as DocumentDomainError).code).toBe(
            DocumentErrorCode.DOCUMENT_INVALID_FILENAME,
          );
        }
      }
    });

    it('should reject filenames without a basename or without extension with 415', () => {
      for (const badName of ['.pdf', 'noextension', 'file.']) {
        try {
          validateDocumentFilename(badName);
          expect.unreachable(`Expected filename "${badName}" to fail`);
        } catch (error) {
          expect(error).toBeInstanceOf(DocumentDomainError);
          expect((error as DocumentDomainError).httpStatus).toBe(
            HttpStatus.UNSUPPORTED_MEDIA_TYPE,
          );
          expect((error as DocumentDomainError).code).toBe(
            DocumentErrorCode.DOCUMENT_UNSUPPORTED_MEDIA_TYPE,
          );
        }
      }
    });
  });

  describe('validateUploadedDocument', () => {
    it('should accept valid PDF and XLSX files within size limit', () => {
      const pdf = validateUploadedDocument(
        {
          originalname: 'apuntes-nube.pdf',
          mimetype: 'application/pdf',
          size: PDF_BYTES.length,
          buffer: PDF_BYTES,
        },
        1024,
      );
      expect(pdf).toMatchObject({
        originalName: 'apuntes-nube.pdf',
        mediaType: AllowedDocumentMediaType.PDF,
        extension: AllowedDocumentExtension.PDF,
        sizeBytes: PDF_BYTES.length,
      });

      const xlsx = validateUploadedDocument(
        {
          originalname: 'horario.xlsx',
          mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          size: XLSX_BYTES.length,
          buffer: XLSX_BYTES,
        },
        1024,
      );
      expect(xlsx).toMatchObject({
        originalName: 'horario.xlsx',
        mediaType: AllowedDocumentMediaType.XLSX,
        extension: AllowedDocumentExtension.XLSX,
        sizeBytes: XLSX_BYTES.length,
      });
    });

    it('should reject missing and empty files with 400', () => {
      expect(() => validateUploadedDocument(undefined, 1024)).toThrow(DocumentDomainError);
      try {
        validateUploadedDocument(undefined, 1024);
      } catch (error) {
        expect((error as DocumentDomainError).httpStatus).toBe(HttpStatus.BAD_REQUEST);
        expect((error as DocumentDomainError).code).toBe(DocumentErrorCode.DOCUMENT_REQUIRED);
      }

      try {
        validateUploadedDocument(
          {
            originalname: 'vacio.pdf',
            mimetype: 'application/pdf',
            size: 0,
            buffer: Buffer.alloc(0),
          },
          1024,
        );
        expect.unreachable('Expected empty file to fail');
      } catch (error) {
        expect((error as DocumentDomainError).httpStatus).toBe(HttpStatus.BAD_REQUEST);
        expect((error as DocumentDomainError).code).toBe(DocumentErrorCode.DOCUMENT_EMPTY);
      }
    });

    it('should reject files exceeding max bytes with 413', () => {
      const largePdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2048, 0x41)]);
      try {
        validateUploadedDocument(
          {
            originalname: 'grande.pdf',
            mimetype: 'application/pdf',
            size: largePdf.length,
            buffer: largePdf,
          },
          1024,
        );
        expect.unreachable('Expected oversized file to fail');
      } catch (error) {
        expect((error as DocumentDomainError).httpStatus).toBe(HttpStatus.PAYLOAD_TOO_LARGE);
        expect((error as DocumentDomainError).code).toBe(DocumentErrorCode.DOCUMENT_TOO_LARGE);
      }
    });

    it('should reject unsupported media types and extensions with 415', () => {
      try {
        validateUploadedDocument(
          {
            originalname: 'script.txt',
            mimetype: 'text/plain',
            size: 5,
            buffer: Buffer.from('hello'),
          },
          1024,
        );
        expect.unreachable('Expected unsupported MIME to fail');
      } catch (error) {
        expect((error as DocumentDomainError).httpStatus).toBe(HttpStatus.UNSUPPORTED_MEDIA_TYPE);
        expect((error as DocumentDomainError).code).toBe(
          DocumentErrorCode.DOCUMENT_UNSUPPORTED_MEDIA_TYPE,
        );
      }
    });

    it('should reject incoherent MIME vs extension and invalid magic bytes with 422', () => {
      // PDF extension with XLSX MIME
      try {
        validateUploadedDocument(
          {
            originalname: 'falso.pdf',
            mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            size: PDF_BYTES.length,
            buffer: PDF_BYTES,
          },
          1024,
        );
        expect.unreachable('Expected MIME/extension mismatch to fail');
      } catch (error) {
        expect((error as DocumentDomainError).httpStatus).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
        expect((error as DocumentDomainError).code).toBe(
          DocumentErrorCode.DOCUMENT_SIGNATURE_MISMATCH,
        );
      }

      // Plain text disguised as PDF
      try {
        validateUploadedDocument(
          {
            originalname: 'disfrazado.pdf',
            mimetype: 'application/pdf',
            size: 16,
            buffer: Buffer.from('not really a pdf'),
          },
          1024,
        );
        expect.unreachable('Expected bad PDF signature to fail');
      } catch (error) {
        expect((error as DocumentDomainError).httpStatus).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
        expect((error as DocumentDomainError).code).toBe(
          DocumentErrorCode.DOCUMENT_SIGNATURE_MISMATCH,
        );
      }

      // PDF bytes disguised as XLSX
      try {
        validateUploadedDocument(
          {
            originalname: 'disfrazado.xlsx',
            mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            size: PDF_BYTES.length,
            buffer: PDF_BYTES,
          },
          1024,
        );
        expect.unreachable('Expected bad XLSX signature to fail');
      } catch (error) {
        expect((error as DocumentDomainError).httpStatus).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
        expect((error as DocumentDomainError).code).toBe(
          DocumentErrorCode.DOCUMENT_SIGNATURE_MISMATCH,
        );
      }
    });
  });

  describe('sanitization helpers', () => {
    it('should omit storageKey and ownerId from public document metadata', () => {
      const now = new Date('2026-12-28T16:00:00.000Z');
      const expires = new Date('2027-01-27T16:00:00.000Z');
      const result = toPublicStoredDocument({
        id: '550e8400-e29b-41d4-a716-446655440000',
        ownerId: '00000000-0000-4000-8000-000000000001',
        originalName: 'horario.pdf',
        mediaType: AllowedDocumentMediaType.PDF,
        extension: AllowedDocumentExtension.PDF,
        sizeBytes: 120,
        checksumSha256: 'abc123',
        purpose: DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT,
        storageKey: '550e8400-e29b-41d4-a716-446655440000.pdf',
        createdAt: now,
        expiresAt: expires,
      });

      expect(result).toEqual({
        documentId: '550e8400-e29b-41d4-a716-446655440000',
        fileName: 'horario.pdf',
        mediaType: AllowedDocumentMediaType.PDF,
        extension: AllowedDocumentExtension.PDF,
        sizeBytes: 120,
        checksumSha256: 'abc123',
        purpose: DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT,
        createdAt: now,
        expiresAt: expires,
      });
      expect(result).not.toHaveProperty('storageKey');
      expect(result).not.toHaveProperty('ownerId');
    });

    it('should build a safe attachment Content-Disposition header', () => {
      const header = buildSafeContentDisposition('Apuntes Cálculo (2026).pdf');
      expect(header).toMatch(/^attachment; filename="Apuntes C_lculo \(2026\)\.pdf"; filename\*=UTF-8''/);
      expect(header).not.toContain('\r');
      expect(header).not.toContain('\n');
    });
  });
});
