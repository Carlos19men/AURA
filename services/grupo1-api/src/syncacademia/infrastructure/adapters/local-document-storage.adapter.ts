import { Injectable } from '@nestjs/common';
import {
  BYTES_PER_MIB,
  MimeType,
} from '../../../common/constants/http.constants.js';
import type {
  DocumentStoragePort,
  StoredDocumentDescriptor,
} from '../../application/ports/document-storage.port.js';
import {
  ScheduleImportPurpose,
  StorageMode,
} from '../../domain/syncacademia.enums.js';
import {
  LocalDoubleDefaults,
  PDF_FILE_EXTENSION,
  PNG_FILE_EXTENSION,
} from '../../syncacademia.constants.js';

const FIXTURE_OWNER = {
  PRIMARY: 'fixture-student-001',
  SECONDARY: 'fixture-student-002',
} as const;

const FIXTURE_PERIOD_ID = '2026-1';

const FIXTURE_SIZE_BYTES = {
  VALID_PDF: 124_580,
  SCANNED_PDF: 482_100,
  CORRUPT_PDF: 2_048,
  ENCRYPTED_PDF: 64_000,
  FAKE_MIME_PDF: 12_400,
  TOO_MANY_PAGES_PDF: 310_000,
  OTHER_OWNER_PDF: 98_400,
  INVALID_FORMAT_PNG: 42_100,
  RESTRICTED_PURPOSE_PDF: 85_000,
  OVERSIZED_PDF: LocalDoubleDefaults.OVERSIZED_FIXTURE_PDF_MIB * BYTES_PER_MIB,
} as const;

const FIXTURE_PAGE_COUNT = {
  SINGLE: 1,
  DOUBLE: 2,
  TRIPLE: 3,
  LARGE: 10,
  EXCEEDED: 55,
} as const;

const DEFAULT_FIXTURE_METADATA = {
  synthetic: true,
  sourceChannel: LocalDoubleDefaults.STORAGE_SOURCE_CHANNEL,
} as const;

function buildDigitalPdfBuffer(pageCount: number): Buffer {
  const pages = Array.from({ length: pageCount }, (_, index) => {
    const objId = 3 + index;
    return `${objId} 0 obj\n<< /Type /Page /Resources << /Font << /F1 1 0 R >> >> >>\nendobj`;
  }).join('\n');

  return Buffer.from(
    [
      '%PDF-1.4',
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
      `2 0 obj\n<< /Type /Pages /Count ${pageCount} >>\nendobj`,
      pages,
      '99 0 obj\n<< /Length 16 >>\nstream\nBT (Horario) Tj ET\nendstream\nendobj',
      '%%EOF',
    ].join('\n'),
    'latin1',
  );
}

function buildScannedPdfBuffer(pageCount: number): Buffer {
  const pages = Array.from({ length: pageCount }, (_, index) => {
    const objId = 3 + index;
    return `${objId} 0 obj\n<< /Type /Page >>\nendobj`;
  }).join('\n');

  return Buffer.from(
    [
      '%PDF-1.4',
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
      `2 0 obj\n<< /Type /Pages /Count ${pageCount} >>\nendobj`,
      pages,
      '99 0 obj\n<< /Type /XObject /Subtype /Image /Width 100 /Height 100 >>\nendobj',
      '%%EOF',
    ].join('\n'),
    'latin1',
  );
}

function buildEncryptedPdfBuffer(): Buffer {
  return Buffer.from(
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
}

function buildCorruptPdfBuffer(): Buffer {
  return Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj', 'latin1');
}

function buildFakePdfBuffer(): Buffer {
  return Buffer.from('\x89PNG\r\n\x1a\nfake-pdf-payload', 'latin1');
}

const DEFAULT_FIXTURES: readonly StoredDocumentDescriptor[] = [
  {
    documentId: 'doc-horario-2026-01',
    ownerExternalId: FIXTURE_OWNER.PRIMARY,
    allowedPurposes: [ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT],
    periodId: FIXTURE_PERIOD_ID,
    mimeType: MimeType.APPLICATION_PDF,
    extension: PDF_FILE_EXTENSION,
    fileName: 'horario-2026-1.pdf',
    sizeBytes: FIXTURE_SIZE_BYTES.VALID_PDF,
    checksumSha256: 'synthetic-sha256-doc-horario-2026-01',
    pageCount: FIXTURE_PAGE_COUNT.DOUBLE,
    storageMode: StorageMode.LOCAL_DOUBLE,
    uploadedAt: '2026-12-12T10:00:00.000Z',
    metadata: { ...DEFAULT_FIXTURE_METADATA },
  },
  {
    documentId: 'doc-horario-escaneado-2026-01',
    ownerExternalId: FIXTURE_OWNER.PRIMARY,
    allowedPurposes: [ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT],
    periodId: FIXTURE_PERIOD_ID,
    mimeType: MimeType.APPLICATION_PDF,
    extension: PDF_FILE_EXTENSION,
    fileName: 'horario-escaneado-2026-1.pdf',
    sizeBytes: FIXTURE_SIZE_BYTES.SCANNED_PDF,
    checksumSha256: 'synthetic-sha256-doc-horario-escaneado-2026-01',
    pageCount: FIXTURE_PAGE_COUNT.SINGLE,
    storageMode: StorageMode.LOCAL_DOUBLE,
    uploadedAt: '2026-12-12T10:02:00.000Z',
    metadata: { ...DEFAULT_FIXTURE_METADATA },
  },
  {
    documentId: 'doc-horario-corrupto',
    ownerExternalId: FIXTURE_OWNER.PRIMARY,
    allowedPurposes: [ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT],
    periodId: FIXTURE_PERIOD_ID,
    mimeType: MimeType.APPLICATION_PDF,
    extension: PDF_FILE_EXTENSION,
    fileName: 'horario-corrupto.pdf',
    sizeBytes: FIXTURE_SIZE_BYTES.CORRUPT_PDF,
    checksumSha256: 'synthetic-sha256-doc-horario-corrupto',
    pageCount: FIXTURE_PAGE_COUNT.SINGLE,
    storageMode: StorageMode.LOCAL_DOUBLE,
    uploadedAt: '2026-12-12T10:03:00.000Z',
    metadata: { ...DEFAULT_FIXTURE_METADATA },
  },
  {
    documentId: 'doc-horario-protegido',
    ownerExternalId: FIXTURE_OWNER.PRIMARY,
    allowedPurposes: [ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT],
    periodId: FIXTURE_PERIOD_ID,
    mimeType: MimeType.APPLICATION_PDF,
    extension: PDF_FILE_EXTENSION,
    fileName: 'horario-protegido.pdf',
    sizeBytes: FIXTURE_SIZE_BYTES.ENCRYPTED_PDF,
    checksumSha256: 'synthetic-sha256-doc-horario-protegido',
    pageCount: FIXTURE_PAGE_COUNT.SINGLE,
    storageMode: StorageMode.LOCAL_DOUBLE,
    uploadedAt: '2026-12-12T10:04:00.000Z',
    metadata: { ...DEFAULT_FIXTURE_METADATA },
  },
  {
    documentId: 'doc-horario-mime-falso',
    ownerExternalId: FIXTURE_OWNER.PRIMARY,
    allowedPurposes: [ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT],
    periodId: FIXTURE_PERIOD_ID,
    mimeType: MimeType.APPLICATION_PDF,
    extension: PDF_FILE_EXTENSION,
    fileName: 'horario-falso.pdf',
    sizeBytes: FIXTURE_SIZE_BYTES.FAKE_MIME_PDF,
    checksumSha256: 'synthetic-sha256-doc-horario-mime-falso',
    pageCount: FIXTURE_PAGE_COUNT.SINGLE,
    storageMode: StorageMode.LOCAL_DOUBLE,
    uploadedAt: '2026-12-12T10:04:30.000Z',
    metadata: { ...DEFAULT_FIXTURE_METADATA },
  },
  {
    documentId: 'doc-horario-paginas-excedidas',
    ownerExternalId: FIXTURE_OWNER.PRIMARY,
    allowedPurposes: [ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT],
    periodId: FIXTURE_PERIOD_ID,
    mimeType: MimeType.APPLICATION_PDF,
    extension: PDF_FILE_EXTENSION,
    fileName: 'horario-extenso.pdf',
    sizeBytes: FIXTURE_SIZE_BYTES.TOO_MANY_PAGES_PDF,
    checksumSha256: 'synthetic-sha256-doc-horario-paginas-excedidas',
    pageCount: FIXTURE_PAGE_COUNT.EXCEEDED,
    storageMode: StorageMode.LOCAL_DOUBLE,
    uploadedAt: '2026-12-12T10:04:45.000Z',
    metadata: { ...DEFAULT_FIXTURE_METADATA },
  },
  {
    documentId: 'doc-horario-ajeno-2026-01',
    ownerExternalId: FIXTURE_OWNER.SECONDARY,
    allowedPurposes: [ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT],
    periodId: FIXTURE_PERIOD_ID,
    mimeType: MimeType.APPLICATION_PDF,
    extension: PDF_FILE_EXTENSION,
    fileName: 'horario-otro-estudiante.pdf',
    sizeBytes: FIXTURE_SIZE_BYTES.OTHER_OWNER_PDF,
    checksumSha256: 'synthetic-sha256-doc-horario-ajeno-2026-01',
    pageCount: FIXTURE_PAGE_COUNT.SINGLE,
    storageMode: StorageMode.LOCAL_DOUBLE,
    uploadedAt: '2026-12-12T10:05:00.000Z',
    metadata: { ...DEFAULT_FIXTURE_METADATA },
  },
  {
    documentId: 'doc-horario-formato-invalido',
    ownerExternalId: FIXTURE_OWNER.PRIMARY,
    allowedPurposes: [ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT],
    periodId: FIXTURE_PERIOD_ID,
    mimeType: MimeType.IMAGE_PNG,
    extension: PNG_FILE_EXTENSION,
    fileName: 'captura-horario.png',
    sizeBytes: FIXTURE_SIZE_BYTES.INVALID_FORMAT_PNG,
    checksumSha256: 'synthetic-sha256-doc-horario-formato-invalido',
    storageMode: StorageMode.LOCAL_DOUBLE,
    uploadedAt: '2026-12-12T10:10:00.000Z',
    metadata: { ...DEFAULT_FIXTURE_METADATA },
  },
  {
    documentId: 'doc-horario-finalidad-restringida',
    ownerExternalId: FIXTURE_OWNER.PRIMARY,
    allowedPurposes: [LocalDoubleDefaults.RESTRICTED_FIXTURE_PURPOSE],
    periodId: FIXTURE_PERIOD_ID,
    mimeType: MimeType.APPLICATION_PDF,
    extension: PDF_FILE_EXTENSION,
    fileName: 'apuntes-clase.pdf',
    sizeBytes: FIXTURE_SIZE_BYTES.RESTRICTED_PURPOSE_PDF,
    checksumSha256: 'synthetic-sha256-doc-horario-finalidad-restringida',
    pageCount: FIXTURE_PAGE_COUNT.TRIPLE,
    storageMode: StorageMode.LOCAL_DOUBLE,
    uploadedAt: '2026-12-12T10:15:00.000Z',
    metadata: { ...DEFAULT_FIXTURE_METADATA },
  },
  {
    documentId: 'doc-horario-excede-tamano',
    ownerExternalId: FIXTURE_OWNER.PRIMARY,
    allowedPurposes: [ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT],
    periodId: FIXTURE_PERIOD_ID,
    mimeType: MimeType.APPLICATION_PDF,
    extension: PDF_FILE_EXTENSION,
    fileName: 'horario-escaneado-pesado.pdf',
    sizeBytes: FIXTURE_SIZE_BYTES.OVERSIZED_PDF,
    checksumSha256: 'synthetic-sha256-doc-horario-excede-tamano',
    pageCount: FIXTURE_PAGE_COUNT.LARGE,
    storageMode: StorageMode.LOCAL_DOUBLE,
    uploadedAt: '2026-12-12T10:20:00.000Z',
    metadata: { ...DEFAULT_FIXTURE_METADATA },
  },
];

function createDefaultFixtureContents(): Map<string, Buffer> {
  return new Map<string, Buffer>([
    ['doc-horario-2026-01', buildDigitalPdfBuffer(FIXTURE_PAGE_COUNT.DOUBLE)],
    [
      'doc-horario-escaneado-2026-01',
      buildScannedPdfBuffer(FIXTURE_PAGE_COUNT.SINGLE),
    ],
    ['doc-horario-corrupto', buildCorruptPdfBuffer()],
    ['doc-horario-protegido', buildEncryptedPdfBuffer()],
    ['doc-horario-mime-falso', buildFakePdfBuffer()],
    [
      'doc-horario-paginas-excedidas',
      buildDigitalPdfBuffer(FIXTURE_PAGE_COUNT.EXCEEDED),
    ],
    [
      'doc-horario-ajeno-2026-01',
      buildDigitalPdfBuffer(FIXTURE_PAGE_COUNT.SINGLE),
    ],
    [
      'doc-horario-finalidad-restringida',
      buildDigitalPdfBuffer(FIXTURE_PAGE_COUNT.TRIPLE),
    ],
    [
      'doc-horario-excede-tamano',
      buildDigitalPdfBuffer(FIXTURE_PAGE_COUNT.LARGE),
    ],
    ['doc-horario-formato-invalido', buildFakePdfBuffer()],
  ]);
}

/**
 * Controlled local document storage double used for development and automated
 * testing while platform-wide document storage is not yet connected.
 */
@Injectable()
export class LocalDocumentStorageAdapter implements DocumentStoragePort {
  readonly storageMode = StorageMode.LOCAL_DOUBLE;
  private readonly documents = new Map<string, StoredDocumentDescriptor>();
  private readonly contents = new Map<string, Buffer>();

  constructor() {
    this.resetFixtures();
  }

  getDocumentDescriptor(
    documentId: string,
  ): Promise<StoredDocumentDescriptor | null> {
    const found = this.documents.get(documentId);
    if (!found) {
      return Promise.resolve(null);
    }

    return Promise.resolve({
      ...found,
      allowedPurposes: [...found.allowedPurposes],
      authorizedActorIds: found.authorizedActorIds
        ? [...found.authorizedActorIds]
        : undefined,
      metadata: found.metadata ? { ...found.metadata } : undefined,
    });
  }

  getDocumentContent(documentId: string): Promise<Buffer | null> {
    const content = this.contents.get(documentId);
    if (!content) {
      return Promise.resolve(null);
    }
    return Promise.resolve(Buffer.from(content));
  }

  registerDocument(
    descriptor: StoredDocumentDescriptor,
    content?: Buffer,
  ): void {
    this.documents.set(descriptor.documentId, {
      ...descriptor,
      storageMode: this.storageMode,
    });
    if (content) {
      this.contents.set(descriptor.documentId, Buffer.from(content));
    } else {
      this.contents.delete(descriptor.documentId);
    }
  }

  removeDocument(documentId: string): void {
    this.documents.delete(documentId);
    this.contents.delete(documentId);
  }

  resetFixtures(): void {
    this.documents.clear();
    this.contents.clear();
    for (const fixture of DEFAULT_FIXTURES) {
      this.documents.set(fixture.documentId, {
        ...fixture,
        allowedPurposes: [...fixture.allowedPurposes],
        metadata: fixture.metadata ? { ...fixture.metadata } : undefined,
      });
    }
    for (const [documentId, buffer] of createDefaultFixtureContents()) {
      this.contents.set(documentId, buffer);
    }
  }
}
