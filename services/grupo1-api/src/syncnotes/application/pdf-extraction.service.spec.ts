import { randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import {
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ContentBlockType,
  MaterialStatus,
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
  Prisma,
} from '@prisma/client';
import { vi } from 'vitest';
import type { GeminiOcrClient } from '../infrastructure/gemini-ocr.client.js';
import { PrismaService } from '../infrastructure/prisma.service.js';
import { ExtractionRepository } from '../infrastructure/persistence/extraction.repository.js';
import { SyncnotesModule } from '../syncnotes.module.js';
import { PdfExtractionService } from './pdf-extraction.service.js';
import {
  PdfDocumentReader,
  SYNCNOTES_PDF_DOCUMENT_READER,
} from '../domain/pdf-extraction.types.js';

interface SyntheticPageSpec {
  contentStream?: string;
  compress?: boolean;
  hasImageXObject?: boolean;
  paintImage?: boolean;
  omitContents?: boolean;
}

function buildTestPdf(
  pages: SyntheticPageSpec[],
  title?: string,
): Buffer {
  const objects: Array<{ id: number; body: Buffer }> = [];
  let nextId = 1;
  const alloc = () => nextId++;

  const catalogId = alloc();
  const pagesId = alloc();
  const regularFontId = alloc();
  const boldFontId = alloc();
  const infoId = title ? alloc() : null;

  objects.push({
    id: regularFontId,
    body: Buffer.from(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      'latin1',
    ),
  });
  objects.push({
    id: boldFontId,
    body: Buffer.from(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
      'latin1',
    ),
  });

  const pageIds: number[] = [];

  for (const page of pages) {
    const pageId = alloc();
    pageIds.push(pageId);

    let imageId: number | null = null;
    if (page.hasImageXObject) {
      imageId = alloc();
      const imageBytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
      objects.push({
        id: imageId,
        body: Buffer.concat([
          Buffer.from(
            `<< /Type /XObject /Subtype /Image /Width 10 /Height 10 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${imageBytes.length} >>\nstream\n`,
            'latin1',
          ),
          imageBytes,
          Buffer.from('\nendstream', 'latin1'),
        ]),
      });
    }

    let contentId: number | null = null;
    if (!page.omitContents) {
      contentId = alloc();
      let streamText = page.contentStream ?? '';
      if (page.paintImage && imageId !== null) {
        streamText = `${streamText}\nq 500 0 0 700 50 50 cm /Im1 Do Q`.trim();
      }
      const streamBytes = page.compress
        ? deflateSync(Buffer.from(streamText, 'latin1'))
        : Buffer.from(streamText, 'latin1');
      const filterPart = page.compress ? ' /Filter /FlateDecode' : '';
      objects.push({
        id: contentId,
        body: Buffer.concat([
          Buffer.from(
            `<< /Length ${streamBytes.length}${filterPart} >>\nstream\n`,
            'latin1',
          ),
          streamBytes,
          Buffer.from('\nendstream', 'latin1'),
        ]),
      });
    }

    const xObjectPart =
      imageId !== null ? ` /XObject << /Im1 ${imageId} 0 R >>` : '';
    const contentsPart =
      contentId !== null ? ` /Contents ${contentId} 0 R` : '';

    objects.push({
      id: pageId,
      body: Buffer.from(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${regularFontId} 0 R /F2 ${boldFontId} 0 R >>${xObjectPart} >>${contentsPart} >>`,
        'latin1',
      ),
    });
  }

  objects.push({
    id: pagesId,
    body: Buffer.from(
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
      'latin1',
    ),
  });
  objects.push({
    id: catalogId,
    body: Buffer.from(
      `<< /Type /Catalog /Pages ${pagesId} 0 R >>`,
      'latin1',
    ),
  });
  if (infoId !== null && title) {
    objects.push({
      id: infoId,
      body: Buffer.from(`<< /Title (${title}) >>`, 'latin1'),
    });
  }

  objects.sort((a, b) => a.id - b.id);
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets: number[] = [0];
  let currentOffset = chunks[0]!.length;

  for (const obj of objects) {
    offsets[obj.id] = currentOffset;
    const header = Buffer.from(`${obj.id} 0 obj\n`, 'latin1');
    const footer = Buffer.from('\nendobj\n', 'latin1');
    chunks.push(header, obj.body, footer);
    currentOffset += header.length + obj.body.length + footer.length;
  }

  const xrefOffset = currentOffset;
  const xrefLines = ['xref', `0 ${nextId}`, '0000000000 65535 f '];
  for (let id = 1; id < nextId; id += 1) {
    xrefLines.push(`${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n `);
  }
  const infoTrailer = infoId !== null ? ` /Info ${infoId} 0 R` : '';
  chunks.push(
    Buffer.from(
      `${xrefLines.join('\n')}\ntrailer\n<< /Size ${nextId} /Root ${catalogId} 0 R${infoTrailer} >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
      'latin1',
    ),
  );
  return Buffer.concat(chunks);
}

interface StoredOwner {
  id: string;
  externalId: string;
}

interface StoredSource {
  id: string;
  materialId: string;
  reference: string | null;
  label: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}

interface StoredMaterial {
  id: string;
  ownerId: string;
  subjectId: string;
  periodId: string;
  title: string;
  status: MaterialStatus;
}

interface StoredVersion {
  id: string;
  materialId: string;
  versionNumber: number;
  status: MaterialVersionStatus;
  checksum: string | null;
}

interface StoredBlock {
  id: string;
  versionId: string;
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator: Prisma.JsonValue;
}

interface StoredOperation {
  id: string;
  materialId: string;
  versionId: string | null;
  operationType: OperationType;
  status: OperationStatus;
  errorCode: string | null;
  errorMessage: string | null;
  retentionUntil: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
}

function createInMemoryExtractionStore() {
  const owners = new Map<string, StoredOwner>();
  const materials = new Map<string, StoredMaterial>();
  const sources = new Map<string, StoredSource>();
  const versions = new Map<string, StoredVersion>();
  const blocks = new Map<string, StoredBlock>();
  const operations = new Map<string, StoredOperation>();

  const seedPdfMaterial = (overrides?: {
    ownerExternalId?: string;
    documentId?: string;
    status?: MaterialStatus;
    format?: 'pdf' | 'xlsx';
    mediaType?: string;
    extension?: string;
    label?: string | null;
    declaredMetadata?: Record<string, unknown> | null;
    omitSource?: boolean;
  }) => {
    const owner: StoredOwner = {
      id: randomUUID(),
      externalId: overrides?.ownerExternalId ?? `owner-${randomUUID()}`,
    };
    owners.set(owner.id, owner);

    const material: StoredMaterial = {
      id: randomUUID(),
      ownerId: owner.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: 'Apuntes de Calculo I',
      status: overrides?.status ?? 'ACTIVE',
    };
    materials.set(material.id, material);

    const format = overrides?.format ?? 'pdf';
    if (!overrides?.omitSource) {
      const source: StoredSource = {
        id: randomUUID(),
        materialId: material.id,
        reference: overrides?.documentId ?? `doc-${randomUUID()}`,
        label: overrides?.label === undefined ? format : overrides.label,
        metadata: {
          purpose: 'study',
          fileName: format === 'pdf' ? 'apuntes.pdf' : 'tabla.xlsx',
          fileSize: 4096,
          format,
          mediaType:
            overrides?.mediaType ??
            (format === 'pdf'
              ? 'application/pdf'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
          extension: overrides?.extension ?? (format === 'pdf' ? '.pdf' : '.xlsx'),
          declaredMetadata: overrides?.declaredMetadata ?? null,
        },
        createdAt: new Date(),
      };
      sources.set(source.id, source);
    }

    return { owner, material };
  };

  const prisma = {
    studyMaterial: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const material = materials.get(where.id);
        if (!material) {
          return null;
        }
        const owner = owners.get(material.ownerId)!;
        const materialSources = [...sources.values()]
          .filter((s) => s.materialId === material.id)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .slice(0, 1);
        const latestVersions = [...versions.values()]
          .filter((v) => v.materialId === material.id)
          .sort((a, b) => b.versionNumber - a.versionNumber)
          .slice(0, 1);

        return {
          ...material,
          owner: { ...owner },
          sources: materialSources.map((s) => ({ ...s })),
          versions: latestVersions.map((v) => ({
            versionNumber: v.versionNumber,
          })),
        };
      },
    },
    materialVersion: {
      create: async ({
        data,
      }: {
        data: {
          materialId: string;
          versionNumber: number;
          status: MaterialVersionStatus;
          checksum?: string | null;
        };
      }) => {
        const version: StoredVersion = {
          id: randomUUID(),
          materialId: data.materialId,
          versionNumber: data.versionNumber,
          status: data.status,
          checksum: data.checksum ?? null,
        };
        versions.set(version.id, version);
        return { ...version };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: {
          status?: MaterialVersionStatus;
          blocks?: {
            create: Array<{
              ordinal: number;
              blockType: ContentBlockType;
              text: string;
              sourceLocator: Prisma.JsonValue;
            }>;
          };
        };
      }) => {
        const version = versions.get(where.id);
        if (!version) {
          throw new Error(`Version ${where.id} not found`);
        }
        if (data.status) {
          version.status = data.status;
        }
        const createdBlocks: StoredBlock[] = [];
        if (data.blocks?.create) {
          for (const blockInput of data.blocks.create) {
            const block: StoredBlock = {
              id: randomUUID(),
              versionId: version.id,
              ordinal: blockInput.ordinal,
              blockType: blockInput.blockType,
              text: blockInput.text,
              sourceLocator: blockInput.sourceLocator,
            };
            blocks.set(block.id, block);
            createdBlocks.push({ ...block });
          }
        }
        createdBlocks.sort((a, b) => a.ordinal - b.ordinal);
        return { ...version, blocks: createdBlocks };
      },
    },
    processingOperation: {
      create: async ({
        data,
      }: {
        data: {
          materialId: string;
          versionId?: string | null;
          operationType: OperationType;
          status: OperationStatus;
          startedAt?: Date | null;
          retentionUntil?: Date | null;
        };
      }) => {
        const op: StoredOperation = {
          id: randomUUID(),
          materialId: data.materialId,
          versionId: data.versionId ?? null,
          operationType: data.operationType,
          status: data.status,
          errorCode: null,
          errorMessage: null,
          retentionUntil: data.retentionUntil ?? null,
          startedAt: data.startedAt ?? null,
          completedAt: null,
        };
        operations.set(op.id, op);
        return { ...op };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<StoredOperation>;
      }) => {
        const op = operations.get(where.id);
        if (!op) {
          throw new Error(`Operation ${where.id} not found`);
        }
        Object.assign(op, data);
        return { ...op };
      },
    },
  };

  return { prisma, seedPdfMaterial, versions, blocks, operations };
}

describe('PdfExtractionService (SN-07)', () => {
  it('should persist version, sourceLocator blocks, and EXTRACT operation when PDF is textual', async () => {
    const store = createInMemoryExtractionStore();
    const { owner, material } = store.seedPdfMaterial({
      documentId: 'doc-pdf-valid-01',
    });
    const service = new PdfExtractionService(
      new ExtractionRepository(store.prisma as unknown as PrismaService),
    );

    const pdfBuffer = buildTestPdf(
      [
        {
          contentStream: [
            'BT',
            '/F2 18 Tf 72 720 Td (Tema 1: Derivadas) Tj',
            '/F1 12 Tf 0 -28 Td (La derivada representa la tasa instantanea de cambio.) Tj',
            'ET',
          ].join('\n'),
        },
        {
          compress: true,
          contentStream: [
            'BT',
            '/F1 12 Tf 72 720 Td (Regla de la cadena aplicada a funciones compuestas.) Tj',
            'ET',
          ].join('\n'),
        },
      ],
      'Guia de Derivadas',
    );

    const result = await service.extractMaterialPdf({
      materialId: material.id,
      ownerId: owner.externalId,
      content: pdfBuffer,
    });

    expect(result.status).toBe('extracted');
    expect(result.materialId).toBe(material.id);
    expect(result.documentId).toBe('doc-pdf-valid-01');
    expect(result.versionNumber).toBe(1);
    expect(result.versionStatus).toBe('READY');
    expect(result.operationStatus).toBe('SUCCEEDED');
    expect(result.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.title).toBe('Guia de Derivadas');
    expect(result.pageCount).toBe(2);
    expect(result.requiresReview).toBe(false);
    expect(result.error).toBeNull();
    expect(result.blocks).toHaveLength(3);

    expect(result.blocks[0]).toMatchObject({
      versionId: result.versionId,
      ordinal: 0,
      blockType: 'TEXT',
      text: 'Tema 1: Derivadas',
      sourceLocator: {
        format: 'pdf',
        page: 1,
        pageCount: 2,
        blockIndexOnPage: 1,
        localizer: 'page:1#block:1',
        kind: 'heading',
        heading: 'Tema 1: Derivadas',
        documentId: 'doc-pdf-valid-01',
        materialId: material.id,
        versionNumber: 1,
      },
    });
    expect(result.blocks[2]?.sourceLocator).toMatchObject({
      page: 2,
      localizer: 'page:2#block:1',
      materialId: material.id,
      versionNumber: 1,
    });

    const persistedOp = store.operations.get(result.operationId);
    expect(persistedOp).toMatchObject({
      materialId: material.id,
      versionId: result.versionId,
      operationType: 'EXTRACT',
      status: 'SUCCEEDED',
      errorCode: null,
      errorMessage: null,
    });
  });

  it('should create sequential versions without overwriting previous blocks when extracted again', async () => {
    const store = createInMemoryExtractionStore();
    const { owner, material } = store.seedPdfMaterial();
    const service = new PdfExtractionService(
      new ExtractionRepository(store.prisma as unknown as PrismaService),
    );

    const v1 = await service.extractMaterialPdf({
      materialId: material.id,
      ownerId: owner.id,
      content: buildTestPdf([
        {
          contentStream:
            'BT /F1 12 Tf 72 720 Td (Primera version de los apuntes de fisica.) Tj ET',
        },
      ]),
    });
    const v2 = await service.extractMaterialPdf({
      materialId: material.id,
      ownerId: owner.id,
      content: buildTestPdf([
        {
          contentStream:
            'BT /F1 12 Tf 72 720 Td (Segunda version ampliada de los apuntes de fisica.) Tj ET',
        },
      ]),
    });

    expect(v1.versionNumber).toBe(1);
    expect(v2.versionNumber).toBe(2);
    expect(v1.versionId).not.toBe(v2.versionId);
    expect(v1.blocks[0]?.sourceLocator.versionNumber).toBe(1);
    expect(v2.blocks[0]?.sourceLocator.versionNumber).toBe(2);
    expect(store.versions.size).toBe(2);
    expect(store.blocks.size).toBe(2);
  });

  it('should read PDF via injected PdfDocumentReader when content is not passed directly', async () => {
    const store = createInMemoryExtractionStore();
    const { owner, material } = store.seedPdfMaterial({
      documentId: 'doc-via-reader-01',
    });
    const readPdfMock = vi.fn().mockResolvedValue({
      content: buildTestPdf([
        {
          contentStream:
            'BT /F1 12 Tf 72 720 Td (Contenido leido desde el puerto documental autorizado.) Tj ET',
        },
      ]),
    });
    const readerMock: PdfDocumentReader = {
      readPdf: readPdfMock,
    };

    const service = new PdfExtractionService(
      new ExtractionRepository(store.prisma as unknown as PrismaService),
      readerMock,
    );

    const result = await service.extractMaterialPdf({
      materialId: material.id,
      ownerId: owner.id,
    });

    expect(readPdfMock).toHaveBeenCalledWith({
      documentId: 'doc-via-reader-01',
      ownerId: owner.id,
      materialId: material.id,
    });
    expect(result.status).toBe('extracted');
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]?.text).toBe(
      'Contenido leido desde el puerto documental autorizado.',
    );
  });

  it('should record FAILED version and EXTRACT operation without inventing text when PDF requires OCR', async () => {
    const store = createInMemoryExtractionStore();
    const { owner, material } = store.seedPdfMaterial({
      documentId: 'doc-ocr-01',
      declaredMetadata: { requiresOcr: true },
    });
    const service = new PdfExtractionService(
      new ExtractionRepository(store.prisma as unknown as PrismaService),
    );

    const scannedPdf = buildTestPdf([
      { hasImageXObject: true, paintImage: true },
    ]);

    const result = await service.extractMaterialPdf({
      materialId: material.id,
      ownerId: owner.id,
      content: scannedPdf,
    });

    expect(result.status).toBe('insufficient_content');
    expect(result.materialId).toBe(material.id);
    expect(result.versionStatus).toBe('FAILED');
    expect(result.operationStatus).toBe('FAILED');
    expect(result.ocrMarked).toBe(true);
    expect(result.ocrRequired).toBe(true);
    expect(result.requiresReview).toBe(true);
    expect(result.blocks).toEqual([]);
    expect(result.error).toMatchObject({ code: 'PDF_OCR_REQUIRED' });
    expect(store.blocks.size).toBe(0);
    expect(store.operations.get(result.operationId)).toMatchObject({
      status: 'FAILED',
      errorCode: 'PDF_OCR_REQUIRED',
      versionId: result.versionId,
    });
  });

  it('should keep the page of each paragraph when a scanned PDF is read', async () => {
    const store = createInMemoryExtractionStore();
    const { owner, material } = store.seedPdfMaterial({ documentId: 'doc-ocr-02' });
    const readPages = vi
      .fn()
      .mockResolvedValueOnce([
        { page: 2, text: 'Ley de Ohm.\n\nV = I x R\nen un resistor.' },
        { page: 9, text: 'Página que no existe.' },
      ])
      .mockRejectedValueOnce(new Error('quota'));
    const service = new PdfExtractionService(
      new ExtractionRepository(store.prisma as unknown as PrismaService),
      undefined,
      undefined,
      undefined,
      { canRead: () => true, readPages } as unknown as GeminiOcrClient,
    );
    const extract = () =>
      service.extractMaterialPdf({
        materialId: material.id,
        ownerId: owner.id,
        content: buildTestPdf([
          { hasImageXObject: true, paintImage: true },
          { hasImageXObject: true, paintImage: true },
        ]),
      });

    const read = await extract();
    expect(read).toMatchObject({
      status: 'extracted',
      requiresReview: true,
      pagesWithoutText: [1],
      error: null,
    });
    expect(
      read.blocks.map(({ text, sourceLocator }) => [text, sourceLocator.page]),
    ).toEqual([
      ['Ley de Ohm.', 2],
      [expect.stringContaining('en un resistor.'), 2],
    ]);

    const unavailable = await extract();
    expect(unavailable.error).toMatchObject({ code: 'PDF_OCR_REQUIRED' });
  });

  it('should record FAILED version and EXTRACT operation when PDF has blank pages or is corrupt', async () => {
    const store = createInMemoryExtractionStore();
    const { owner, material } = store.seedPdfMaterial({
      documentId: 'doc-edge-01',
    });
    const service = new PdfExtractionService(
      new ExtractionRepository(store.prisma as unknown as PrismaService),
    );

    const blankResult = await service.extractMaterialPdf({
      materialId: material.id,
      ownerId: owner.id,
      content: buildTestPdf([{ omitContents: true }]),
    });

    expect(blankResult.status).toBe('insufficient_content');
    expect(blankResult.versionStatus).toBe('FAILED');
    expect(blankResult.operationStatus).toBe('FAILED');
    expect(blankResult.requiresReview).toBe(true);
    expect(blankResult.pagesWithoutText).toEqual([1]);
    expect(blankResult.blocks).toEqual([]);
    expect(blankResult.error).toMatchObject({ code: 'PDF_NO_TEXT_CONTENT' });

    const corruptResult = await service.extractMaterialPdf({
      materialId: material.id,
      ownerId: owner.id,
      content: Buffer.from('corrupt-bytes-not-a-pdf', 'utf8'),
    });

    expect(corruptResult.status).toBe('failed');
    expect(corruptResult.versionNumber).toBe(2);
    expect(corruptResult.versionStatus).toBe('FAILED');
    expect(corruptResult.operationStatus).toBe('FAILED');
    expect(corruptResult.blocks).toEqual([]);
    expect(corruptResult.error).toMatchObject({ code: 'PDF_CORRUPT' });
    expect(store.blocks.size).toBe(0);
  });

  it('should record PDF_DOCUMENT_UNAVAILABLE when neither content nor documentReader is provided', async () => {
    const store = createInMemoryExtractionStore();
    const { owner, material } = store.seedPdfMaterial();
    const service = new PdfExtractionService(
      new ExtractionRepository(store.prisma as unknown as PrismaService),
    );

    const result = await service.extractMaterialPdf({
      materialId: material.id,
      ownerId: owner.id,
    });

    expect(result.status).toBe('failed');
    expect(result.versionStatus).toBe('FAILED');
    expect(result.operationStatus).toBe('FAILED');
    expect(result.error).toMatchObject({ code: 'PDF_DOCUMENT_UNAVAILABLE' });
  });

  it('should reject with 404, 403, or 422 when material validation preconditions fail', async () => {
    const store = createInMemoryExtractionStore();
    const service = new PdfExtractionService(
      new ExtractionRepository(store.prisma as unknown as PrismaService),
    );

    await expect(
      service.extractMaterialPdf({ materialId: 'not-a-uuid' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      service.extractMaterialPdf({ materialId: randomUUID() }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const activePdf = store.seedPdfMaterial();
    await expect(
      service.extractMaterialPdf({
        materialId: activePdf.material.id,
        ownerId: randomUUID(),
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const revokedPdf = store.seedPdfMaterial({ status: 'REVOKED' });
    await expect(
      service.extractMaterialPdf({
        materialId: revokedPdf.material.id,
        ownerId: revokedPdf.owner.id,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    const xlsxMaterial = store.seedPdfMaterial({ format: 'xlsx' });
    await expect(
      service.extractMaterialPdf({
        materialId: xlsxMaterial.material.id,
        ownerId: xlsxMaterial.owner.id,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('should wire PdfExtractionService through SyncnotesModule when reader override is provided', async () => {
    const store = createInMemoryExtractionStore();
    const { owner, material } = store.seedPdfMaterial({
      documentId: 'doc-module-01',
    });
    const reader: PdfDocumentReader = {
      readPdf: async () => ({
        content: buildTestPdf([
          {
            contentStream:
              'BT /F1 12 Tf 72 720 Td (Extraccion desacoplada integrada en SyncnotesModule.) Tj ET',
          },
        ]),
      }),
    };

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .overrideProvider(SYNCNOTES_PDF_DOCUMENT_READER)
      .useValue(reader)
      .compile();

    try {
      const service = moduleFixture.get(PdfExtractionService);
      const result = await service.extractMaterialPdf({
        materialId: material.id,
        ownerId: owner.id,
      });

      expect(result.status).toBe('extracted');
      expect(result.blocks).toHaveLength(1);
    } finally {
      await moduleFixture.close();
    }
  });
});

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite('PdfExtractionService PostgreSQL integration (SN-07)', () => {
  it(
    'should persist READY and FAILED versions for valid, OCR, and corrupt PDFs when run on PostgreSQL',
    async () => {
      const moduleFixture = await Test.createTestingModule({
        imports: [SyncnotesModule],
      }).compile();

      const prisma = moduleFixture.get(PrismaService);
      const extractionService = moduleFixture.get(PdfExtractionService);

      try {
        const owner = await prisma.owner.create({
          data: { externalId: `sn07-owner-${randomUUID()}` },
        });
        const documentId = `sn07-doc-${randomUUID()}`;
        const material = await prisma.studyMaterial.create({
          data: {
            ownerId: owner.id,
            subjectId: 'subject-sistemas-operativos',
            periodId: 'period-2026-1',
            title: 'Resumen de Procesos e Hilos',
            visibility: 'PRIVATE',
            sources: {
              create: {
                sourceType: 'EXTERNAL_REFERENCE',
                reference: documentId,
                label: 'pdf',
                metadata: {
                  purpose: 'study',
                  fileName: 'procesos-hilos.pdf',
                  fileSize: 4096,
                  format: 'pdf',
                  mediaType: 'application/pdf',
                  extension: '.pdf',
                  declaredMetadata: null,
                },
              },
            },
          },
        });

        const v1 = await extractionService.extractMaterialPdf({
          materialId: material.id,
          ownerId: owner.id,
          content: buildTestPdf(
            [
              {
                contentStream: [
                  'BT',
                  '/F2 18 Tf 72 720 Td (Planificacion de CPU) Tj',
                  '/F1 12 Tf 0 -26 Td (Round Robin asigna un quantum fijo por proceso.) Tj',
                  'ET',
                ].join('\n'),
              },
              {
                omitContents: true,
              },
            ],
            'Sistemas Operativos',
          ),
        });

        expect(v1.status).toBe('extracted');
        expect(v1.versionNumber).toBe(1);
        expect(v1.versionStatus).toBe('READY');
        expect(v1.operationStatus).toBe('SUCCEEDED');
        expect(v1.pagesWithoutText).toEqual([2]);
        expect(v1.requiresReview).toBe(true);
        expect(v1.blocks).toHaveLength(2);

        const v2Ocr = await extractionService.extractMaterialPdf({
          materialId: material.id,
          ownerId: owner.id,
          requiresOcr: true,
          content: buildTestPdf([{ hasImageXObject: true, paintImage: true }]),
        });

        expect(v2Ocr.status).toBe('insufficient_content');
        expect(v2Ocr.versionNumber).toBe(2);
        expect(v2Ocr.versionStatus).toBe('FAILED');
        expect(v2Ocr.operationStatus).toBe('FAILED');
        expect(v2Ocr.blocks).toEqual([]);
        expect(v2Ocr.error?.code).toBe('PDF_OCR_REQUIRED');

        const v3Corrupt = await extractionService.extractMaterialPdf({
          materialId: material.id,
          ownerId: owner.id,
          content: Buffer.from('corrupt-pdf-payload', 'utf8'),
        });

        expect(v3Corrupt.status).toBe('failed');
        expect(v3Corrupt.versionNumber).toBe(3);
        expect(v3Corrupt.versionStatus).toBe('FAILED');
        expect(v3Corrupt.operationStatus).toBe('FAILED');
        expect(v3Corrupt.error?.code).toBe('PDF_CORRUPT');

        const persisted = await prisma.studyMaterial.findUnique({
          where: { id: material.id },
          include: {
            versions: {
              orderBy: { versionNumber: 'asc' },
              include: { blocks: { orderBy: { ordinal: 'asc' } } },
            },
            operations: {
              where: { operationType: 'EXTRACT' },
              orderBy: { createdAt: 'asc' },
            },
          },
        });

        expect(persisted?.versions).toHaveLength(3);
        expect(persisted?.versions[0]?.status).toBe('READY');
        expect(persisted?.versions[0]?.blocks).toHaveLength(2);
        expect(persisted?.versions[0]?.blocks[0]?.sourceLocator).toMatchObject({
          format: 'pdf',
          page: 1,
          localizer: 'page:1#block:1',
          materialId: material.id,
          versionNumber: 1,
          documentId,
        });
        expect(persisted?.versions[1]?.status).toBe('FAILED');
        expect(persisted?.versions[1]?.blocks).toHaveLength(0);
        expect(persisted?.versions[2]?.status).toBe('FAILED');
        expect(persisted?.versions[2]?.blocks).toHaveLength(0);

        expect(persisted?.operations).toHaveLength(3);
        expect(persisted?.operations[0]?.status).toBe('SUCCEEDED');
        expect(persisted?.operations[1]?.errorCode).toBe('PDF_OCR_REQUIRED');
        expect(persisted?.operations[2]?.errorCode).toBe('PDF_CORRUPT');
      } finally {
        await moduleFixture.close();
      }
    },
    15_000,
  );
});
