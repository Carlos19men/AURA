import {
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import {
  DEFAULT_MAX_FILE_SIZE_BYTES,
  DEFAULT_MIN_FILE_SIZE_BYTES,
  PDF_MEDIA_TYPE,
  XLSX_MEDIA_TYPE,
  validateImportMaterialInput,
} from './import-validation.js';
import { ImportMaterialDto } from '../presentation/dto/import-material.dto.js';

const ENV_KEYS = [
  'SYNCNOTES_MIN_FILE_SIZE_BYTES',
  'SYNCNOTES_MAX_FILE_SIZE_BYTES',
  'SYNCNOTES_MAX_PDF_SIZE_BYTES',
  'SYNCNOTES_MAX_XLSX_SIZE_BYTES',
  'SYNCNOTES_MAX_PDF_PAGES',
  'SYNCNOTES_MAX_XLSX_SHEETS',
] as const;

function basePdfInput(
  overrides: Partial<ImportMaterialDto> = {},
): ImportMaterialDto {
  return {
    documentId: 'document-001',
    ownerId: '00000000-0000-4000-8000-000000000001',
    subjectId: 'subject-calculo-1',
    periodId: 'period-2026-1',
    purpose: 'study',
    fileName: 'apuntes-calculo-1.pdf',
    fileSize: 2048,
    mediaType: PDF_MEDIA_TYPE,
    extension: '.pdf',
    metadata: { title: 'Apuntes de Cálculo I', pageCount: 8 },
    ...overrides,
  };
}

function baseXlsxInput(
  overrides: Partial<ImportMaterialDto> = {},
): ImportMaterialDto {
  return {
    documentId: 'document-002',
    ownerId: '00000000-0000-4000-8000-000000000001',
    subjectId: 'subject-calculo-1',
    periodId: 'period-2026-1',
    purpose: 'course_material',
    fileName: 'ejercicios-calculo-1.xlsx',
    fileSize: 4096,
    mediaType: XLSX_MEDIA_TYPE,
    extension: '.xlsx',
    metadata: {
      title: 'Ejercicios',
      sheetCount: 2,
      sheetNames: ['Limites', 'Derivadas'],
    },
    ...overrides,
  };
}

function expectHttpError(
  fn: () => unknown,
  status: HttpStatus,
  code: string,
): void {
  try {
    fn();
    expect.unreachable(`Expected HttpException ${status} (${code})`);
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    const httpError = error as HttpException;
    expect(httpError.getStatus()).toBe(status);
    expect(httpError.getResponse()).toMatchObject({ code });
  }
}

describe('validateImportMaterialInput (SN-05)', () => {
  const originalEnv: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      originalEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const value = originalEnv[key];
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  describe('valid PDF and XLSX references', () => {
    it('accepts a valid PDF reference with consistent MIME, extension and fileName', () => {
      const result = validateImportMaterialInput(
        basePdfInput({
          documentId: '  document-001  ',
          mediaType: ' APPLICATION/PDF ',
          extension: ' .PDF ',
          fileName: 'Apuntes.PDF',
          fileSize: DEFAULT_MIN_FILE_SIZE_BYTES,
        }),
      );

      expect(result).toMatchObject({
        documentId: 'document-001',
        format: 'pdf',
        mediaType: PDF_MEDIA_TYPE,
        extension: '.pdf',
        fileName: 'Apuntes.PDF',
        fileSize: DEFAULT_MIN_FILE_SIZE_BYTES,
        title: 'Apuntes de Cálculo I',
      });
    });

    it('accepts a valid XLSX reference using extension only and defaults title to fileName', () => {
      const result = validateImportMaterialInput(
        baseXlsxInput({
          mediaType: undefined,
          extension: 'xlsx',
          metadata: undefined,
          fileSize: DEFAULT_MAX_FILE_SIZE_BYTES,
        }),
      );

      expect(result).toMatchObject({
        format: 'xlsx',
        mediaType: XLSX_MEDIA_TYPE,
        extension: '.xlsx',
        title: 'ejercicios-calculo-1.xlsx',
        fileSize: DEFAULT_MAX_FILE_SIZE_BYTES,
      });
    });

    it('accepts a fileName without extension when mediaType is valid', () => {
      const result = validateImportMaterialInput(
        basePdfInput({
          fileName: 'apuntes-sin-extension',
          extension: undefined,
        }),
      );

      expect(result.format).toBe('pdf');
      expect(result.fileName).toBe('apuntes-sin-extension');
    });
  });

  describe('required metadata and reference validation (422)', () => {
    it('rejects missing body with 422 INVALID_INPUT', () => {
      expectHttpError(
        () => validateImportMaterialInput(undefined),
        HttpStatus.UNPROCESSABLE_ENTITY,
        'INVALID_INPUT',
      );
    });

    it.each([
      ['documentId', { documentId: '   ' }],
      ['ownerId', { ownerId: '' }],
      ['subjectId', { subjectId: undefined }],
      ['periodId', { periodId: undefined }],
      ['purpose', { purpose: ' ' }],
      ['fileName', { fileName: '' }],
      ['fileSize', { fileSize: undefined }],
    ])('rejects missing or blank %s with 422 INVALID_INPUT', (_field, override) => {
      expectHttpError(
        () => validateImportMaterialInput(basePdfInput(override)),
        HttpStatus.UNPROCESSABLE_ENTITY,
        'INVALID_INPUT',
      );
    });

    it.each([
      'https://example.com/private.pdf',
      'http://localhost/file.pdf',
      'ftp://files.local/doc.xlsx',
      'file:///etc/passwd',
      'data:application/pdf;base64,AAAA',
      '//example.com/private.pdf',
      '../escaped-doc',
      'a'.repeat(129),
    ])(
      'rejects invalid documentId reference %s with 422 INVALID_DOCUMENT_REFERENCE',
      (documentId) => {
        expectHttpError(
          () => validateImportMaterialInput(basePdfInput({ documentId })),
          HttpStatus.UNPROCESSABLE_ENTITY,
          'INVALID_DOCUMENT_REFERENCE',
        );
      },
    );

    it('rejects unsupported purpose with 422 INVALID_PURPOSE', () => {
      expectHttpError(
        () => validateImportMaterialInput(basePdfInput({ purpose: 'schedule' })),
        HttpStatus.UNPROCESSABLE_ENTITY,
        'INVALID_PURPOSE',
      );
    });

    it.each([
      '../apuntes.pdf',
      'folder/apuntes.pdf',
      'folder\\apuntes.pdf',
      '.pdf',
      'apuntes.',
      'apuntes\u0000.pdf',
      `${'a'.repeat(252)}.pdf`,
    ])(
      'rejects invalid fileName %s with 422 INVALID_FILE_NAME',
      (fileName) => {
        expectHttpError(
          () => validateImportMaterialInput(basePdfInput({ fileName })),
          HttpStatus.UNPROCESSABLE_ENTITY,
          'INVALID_FILE_NAME',
        );
      },
    );
  });

  describe('unsupported format validation (415)', () => {
    it('rejects when neither mediaType nor extension is provided', () => {
      expectHttpError(
        () =>
          validateImportMaterialInput(
            basePdfInput({ mediaType: undefined, extension: undefined }),
          ),
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        'UNSUPPORTED_FORMAT',
      );
    });

    it.each([
      ['legacy xls MIME', { mediaType: 'application/vnd.ms-excel', extension: '.xls', fileName: 'hoja.xls' }],
      ['macro-enabled xlsm MIME', { mediaType: 'application/vnd.ms-excel.sheet.macroenabled.12', extension: '.xlsm', fileName: 'hoja.xlsm' }],
      ['docx MIME', { mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', extension: '.docx', fileName: 'guia.docx' }],
      ['octet-stream MIME', { mediaType: 'application/octet-stream', extension: undefined }],
      ['extension in mediaType field', { mediaType: '.pdf', extension: undefined }],
      ['MIME in extension field', { mediaType: undefined, extension: PDF_MEDIA_TYPE }],
      ['unsupported extension with valid MIME', { mediaType: PDF_MEDIA_TYPE, extension: '.docx' }],
      ['unsupported extension in fileName', { mediaType: XLSX_MEDIA_TYPE, extension: '.xlsx', fileName: 'macros.xlsm' }],
      ['double extension executable in fileName', { mediaType: PDF_MEDIA_TYPE, extension: '.pdf', fileName: 'apuntes.pdf.exe' }],
    ])('rejects %s with 415 UNSUPPORTED_FORMAT', (_label, override) => {
      expectHttpError(
        () => validateImportMaterialInput(basePdfInput(override)),
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        'UNSUPPORTED_FORMAT',
      );
    });
  });

  describe('MIME, extension and fileName consistency (422)', () => {
    it.each([
      [
        'PDF mediaType with XLSX extension',
        basePdfInput({
          mediaType: PDF_MEDIA_TYPE,
          extension: '.xlsx',
          fileName: 'apuntes.pdf',
        }),
      ],
      [
        'XLSX mediaType with PDF extension',
        baseXlsxInput({
          mediaType: XLSX_MEDIA_TYPE,
          extension: '.pdf',
          fileName: 'tabla.xlsx',
        }),
      ],
      [
        'PDF mediaType with XLSX fileName',
        basePdfInput({
          mediaType: PDF_MEDIA_TYPE,
          extension: undefined,
          fileName: 'tabla.xlsx',
        }),
      ],
      [
        'XLSX extension with PDF fileName',
        baseXlsxInput({
          mediaType: undefined,
          extension: '.xlsx',
          fileName: 'apuntes.pdf',
        }),
      ],
    ])('rejects %s with 422 MEDIA_TYPE_EXTENSION_MISMATCH', (_label, payload) => {
      expectHttpError(
        () => validateImportMaterialInput(payload),
        HttpStatus.UNPROCESSABLE_ENTITY,
        'MEDIA_TYPE_EXTENSION_MISMATCH',
      );
    });
  });

  describe('configurable size validation (413 and 422)', () => {
    it.each([0, -1, 1024.5, Number.NaN, Number.POSITIVE_INFINITY, '2048' as never])(
      'rejects non-positive or non-integer fileSize %s with 422 INVALID_FILE_SIZE',
      (fileSize) => {
        expectHttpError(
          () => validateImportMaterialInput(basePdfInput({ fileSize })),
          HttpStatus.UNPROCESSABLE_ENTITY,
          'INVALID_FILE_SIZE',
        );
      },
    );

    it('rejects fileSize below default minimum (1024 bytes) with 422 FILE_TOO_SMALL', () => {
      expectHttpError(
        () => validateImportMaterialInput(basePdfInput({ fileSize: 1023 })),
        HttpStatus.UNPROCESSABLE_ENTITY,
        'FILE_TOO_SMALL',
      );
    });

    it('rejects fileSize above default maximum (25 MiB) with 413 FILE_TOO_LARGE', () => {
      expectHttpError(
        () =>
          validateImportMaterialInput(
            basePdfInput({ fileSize: DEFAULT_MAX_FILE_SIZE_BYTES + 1 }),
          ),
        HttpStatus.PAYLOAD_TOO_LARGE,
        'FILE_TOO_LARGE',
      );
    });

    it('enforces configurable SYNCNOTES_MAX_FILE_SIZE_BYTES and SYNCNOTES_MIN_FILE_SIZE_BYTES', () => {
      process.env.SYNCNOTES_MIN_FILE_SIZE_BYTES = '2048';
      process.env.SYNCNOTES_MAX_FILE_SIZE_BYTES = '4096';

      expectHttpError(
        () => validateImportMaterialInput(basePdfInput({ fileSize: 1500 })),
        HttpStatus.UNPROCESSABLE_ENTITY,
        'FILE_TOO_SMALL',
      );
      expectHttpError(
        () => validateImportMaterialInput(basePdfInput({ fileSize: 5000 })),
        HttpStatus.PAYLOAD_TOO_LARGE,
        'FILE_TOO_LARGE',
      );

      expect(
        validateImportMaterialInput(basePdfInput({ fileSize: 3000 })).fileSize,
      ).toBe(3000);
    });

    it('enforces format-specific size limits for PDF and XLSX', () => {
      process.env.SYNCNOTES_MAX_PDF_SIZE_BYTES = '5000';
      process.env.SYNCNOTES_MAX_XLSX_SIZE_BYTES = '3000';

      expectHttpError(
        () => validateImportMaterialInput(basePdfInput({ fileSize: 5001 })),
        HttpStatus.PAYLOAD_TOO_LARGE,
        'FILE_TOO_LARGE',
      );
      expectHttpError(
        () => validateImportMaterialInput(baseXlsxInput({ fileSize: 3001 })),
        HttpStatus.PAYLOAD_TOO_LARGE,
        'FILE_TOO_LARGE',
      );
      expect(
        validateImportMaterialInput(basePdfInput({ fileSize: 4000 })).fileSize,
      ).toBe(4000);
    });
  });

  describe('optional declared metadata validation (422)', () => {
    it('rejects non-object metadata with 422 INVALID_METADATA', () => {
      expectHttpError(
        () =>
          validateImportMaterialInput(
            basePdfInput({ metadata: ['bad'] as never }),
          ),
        HttpStatus.UNPROCESSABLE_ENTITY,
        'INVALID_METADATA',
      );
    });

    it('rejects non-private visibility declaration with 422 INVALID_METADATA', () => {
      expectHttpError(
        () =>
          validateImportMaterialInput(
            basePdfInput({ metadata: { visibility: 'shared' } }),
          ),
        HttpStatus.UNPROCESSABLE_ENTITY,
        'INVALID_METADATA',
      );
    });

    it('rejects corrupted document metadata with 422 CORRUPTED_DOCUMENT', () => {
      expectHttpError(
        () =>
          validateImportMaterialInput(
            basePdfInput({ metadata: { corrupted: true } }),
          ),
        HttpStatus.UNPROCESSABLE_ENTITY,
        'CORRUPTED_DOCUMENT',
      );
    });

    it.each([
      { encrypted: true },
      { passwordProtected: true },
    ])(
      'rejects protected document metadata %j with 422 DOCUMENT_PROTECTED',
      (metadata) => {
        expectHttpError(
          () => validateImportMaterialInput(basePdfInput({ metadata })),
          HttpStatus.UNPROCESSABLE_ENTITY,
          'DOCUMENT_PROTECTED',
        );
      },
    );

    it('rejects workbook declaring macros with 422 MACROS_NOT_ALLOWED', () => {
      expectHttpError(
        () =>
          validateImportMaterialInput(
            baseXlsxInput({ metadata: { hasMacros: true } }),
          ),
        HttpStatus.UNPROCESSABLE_ENTITY,
        'MACROS_NOT_ALLOWED',
      );
    });

    it.each([
      { sheetCount: 0 },
      { sheetNames: [] },
      { sheetCount: 2, sheetNames: ['SoloUna'] },
      { sheetNames: ['   '] },
    ])(
      'rejects invalid Excel sheet metadata %j with 422 INVALID_METADATA',
      (metadata) => {
        expectHttpError(
          () => validateImportMaterialInput(baseXlsxInput({ metadata })),
          HttpStatus.UNPROCESSABLE_ENTITY,
          'INVALID_METADATA',
        );
      },
    );

    it('rejects PDF pageCount exceeding configurable SYNCNOTES_MAX_PDF_PAGES', () => {
      process.env.SYNCNOTES_MAX_PDF_PAGES = '10';

      expectHttpError(
        () =>
          validateImportMaterialInput(
            basePdfInput({ metadata: { pageCount: 11 } }),
          ),
        HttpStatus.UNPROCESSABLE_ENTITY,
        'INVALID_METADATA',
      );
    });
  });
});
