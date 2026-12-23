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
} as const;

const DEFAULT_FIXTURE_METADATA = {
  synthetic: true,
  sourceChannel: LocalDoubleDefaults.STORAGE_SOURCE_CHANNEL,
} as const;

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

/**
 * Controlled local document storage double used for development and automated
 * testing while platform-wide document storage is not yet connected.
 */
@Injectable()
export class LocalDocumentStorageAdapter implements DocumentStoragePort {
  readonly storageMode = StorageMode.LOCAL_DOUBLE;
  private readonly documents = new Map<string, StoredDocumentDescriptor>();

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

  registerDocument(descriptor: StoredDocumentDescriptor): void {
    this.documents.set(descriptor.documentId, {
      ...descriptor,
      storageMode: this.storageMode,
    });
  }

  removeDocument(documentId: string): void {
    this.documents.delete(documentId);
  }

  resetFixtures(): void {
    this.documents.clear();
    for (const fixture of DEFAULT_FIXTURES) {
      this.documents.set(fixture.documentId, {
        ...fixture,
        allowedPurposes: [...fixture.allowedPurposes],
        metadata: fixture.metadata ? { ...fixture.metadata } : undefined,
      });
    }
  }
}
