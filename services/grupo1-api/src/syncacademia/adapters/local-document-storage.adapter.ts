import { Injectable } from '@nestjs/common';
import {
  DocumentStoragePort,
  StoredDocumentDescriptor,
} from '../ports/document-storage.port.js';

const DEFAULT_FIXTURES: readonly StoredDocumentDescriptor[] = [
  {
    documentId: 'doc-horario-2026-01',
    ownerExternalId: 'fixture-student-001',
    allowedPurposes: ['academic_schedule_import'],
    periodId: '2026-1',
    mimeType: 'application/pdf',
    extension: '.pdf',
    fileName: 'horario-2026-1.pdf',
    sizeBytes: 124_580,
    checksumSha256: 'synthetic-sha256-doc-horario-2026-01',
    pageCount: 2,
    storageMode: 'local_double',
    uploadedAt: '2026-12-12T10:00:00.000Z',
    metadata: {
      synthetic: true,
      sourceChannel: 'platform_upload_double',
    },
  },
  {
    documentId: 'doc-horario-ajeno-2026-01',
    ownerExternalId: 'fixture-student-002',
    allowedPurposes: ['academic_schedule_import'],
    periodId: '2026-1',
    mimeType: 'application/pdf',
    extension: '.pdf',
    fileName: 'horario-otro-estudiante.pdf',
    sizeBytes: 98_400,
    checksumSha256: 'synthetic-sha256-doc-horario-ajeno-2026-01',
    pageCount: 1,
    storageMode: 'local_double',
    uploadedAt: '2026-12-12T10:05:00.000Z',
    metadata: {
      synthetic: true,
      sourceChannel: 'platform_upload_double',
    },
  },
  {
    documentId: 'doc-horario-formato-invalido',
    ownerExternalId: 'fixture-student-001',
    allowedPurposes: ['academic_schedule_import'],
    periodId: '2026-1',
    mimeType: 'image/png',
    extension: '.png',
    fileName: 'captura-horario.png',
    sizeBytes: 42_100,
    checksumSha256: 'synthetic-sha256-doc-horario-formato-invalido',
    storageMode: 'local_double',
    uploadedAt: '2026-12-12T10:10:00.000Z',
    metadata: {
      synthetic: true,
      sourceChannel: 'platform_upload_double',
    },
  },
  {
    documentId: 'doc-horario-finalidad-restringida',
    ownerExternalId: 'fixture-student-001',
    allowedPurposes: ['study_notes_import'],
    periodId: '2026-1',
    mimeType: 'application/pdf',
    extension: '.pdf',
    fileName: 'apuntes-clase.pdf',
    sizeBytes: 85_000,
    checksumSha256: 'synthetic-sha256-doc-horario-finalidad-restringida',
    pageCount: 3,
    storageMode: 'local_double',
    uploadedAt: '2026-12-12T10:15:00.000Z',
    metadata: {
      synthetic: true,
      sourceChannel: 'platform_upload_double',
    },
  },
  {
    documentId: 'doc-horario-excede-tamano',
    ownerExternalId: 'fixture-student-001',
    allowedPurposes: ['academic_schedule_import'],
    periodId: '2026-1',
    mimeType: 'application/pdf',
    extension: '.pdf',
    fileName: 'horario-escaneado-pesado.pdf',
    sizeBytes: 25 * 1024 * 1024,
    checksumSha256: 'synthetic-sha256-doc-horario-excede-tamano',
    pageCount: 10,
    storageMode: 'local_double',
    uploadedAt: '2026-12-12T10:20:00.000Z',
    metadata: {
      synthetic: true,
      sourceChannel: 'platform_upload_double',
    },
  },
];

/**
 * Doble local controlado de almacenamiento documental para desarrollo y pruebas
 * mientras no exista el servicio de almacenamiento de la plataforma común.
 */
@Injectable()
export class LocalDocumentStorageAdapter implements DocumentStoragePort {
  readonly storageMode = 'local_double' as const;
  private readonly documents = new Map<string, StoredDocumentDescriptor>();

  constructor() {
    this.resetFixtures();
  }

  async getDocumentDescriptor(
    documentId: string,
  ): Promise<StoredDocumentDescriptor | null> {
    const found = this.documents.get(documentId);
    if (!found) {
      return null;
    }
    return {
      ...found,
      allowedPurposes: [...found.allowedPurposes],
      authorizedActorIds: found.authorizedActorIds
        ? [...found.authorizedActorIds]
        : undefined,
      metadata: found.metadata ? { ...found.metadata } : undefined,
    };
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
