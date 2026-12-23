import { randomUUID } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import {
  ConflictException,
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
import { PrismaService } from '../infrastructure/prisma.service.js';
import { NormalizationRepository } from '../infrastructure/persistence/normalization.repository.js';
import { SyncnotesModule } from '../syncnotes.module.js';
import { PdfExtractionService } from './pdf-extraction.service.js';
import { XlsxExtractionService } from './xlsx-extraction.service.js';
import { ContentNormalizationService } from './content-normalization.service.js';
import { XLSX_FORMULA_POLICY } from '../domain/xlsx-extraction.types.js';
import type { RawPdfExtractionResult } from '../domain/pdf-extraction.types.js';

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
  visibility: 'PRIVATE' | 'SHARED';
  status: MaterialStatus;
  retentionUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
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
  idempotencyKey: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  retentionUntil: Date | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

function createInMemoryNormalizationStore() {
  const owners = new Map<string, StoredOwner>();
  const materials = new Map<string, StoredMaterial>();
  const sources = new Map<string, StoredSource>();
  const versions = new Map<string, StoredVersion>();
  const blocks = new Map<string, StoredBlock>();
  const operations = new Map<string, StoredOperation>();

  let opTimestampSeq = 0;

  const seedMaterial = (overrides?: {
    format?: 'pdf' | 'xlsx';
    status?: MaterialStatus;
    subjectId?: string;
    periodId?: string;
    documentId?: string;
    declaredMetadata?: Prisma.JsonValue | null;
  }) => {
    const format = overrides?.format ?? 'pdf';
    const owner: StoredOwner = {
      id: randomUUID(),
      externalId: `owner-${randomUUID()}`,
    };
    owners.set(owner.id, owner);

    const now = new Date();
    const material: StoredMaterial = {
      id: randomUUID(),
      ownerId: owner.id,
      subjectId: overrides?.subjectId ?? 'subject-calculo-1',
      periodId: overrides?.periodId ?? 'period-2026-1',
      title:
        format === 'pdf'
          ? 'Apuntes de Cálculo I'
          : 'Planilla de Costos Cloud',
      visibility: 'PRIVATE',
      status: overrides?.status ?? 'ACTIVE',
      retentionUntil: null,
      createdAt: now,
      updatedAt: now,
    };
    materials.set(material.id, material);

    const documentId = overrides?.documentId ?? `doc-${randomUUID()}`;
    const source: StoredSource = {
      id: randomUUID(),
      materialId: material.id,
      reference: documentId,
      label: format,
      metadata: {
        purpose: 'study',
        fileName: format === 'pdf' ? 'apuntes.pdf' : 'costos.xlsx',
        fileSize: 4096,
        format,
        declaredMetadata: overrides?.declaredMetadata ?? null,
      },
      createdAt: new Date(),
    };
    sources.set(source.id, source);

    return { owner, material, source, documentId };
  };

  const seedExtractionVersion = (params: {
    materialId: string;
    versionNumber?: number;
    status?: MaterialVersionStatus;
    checksum?: string | null;
    extractErrorCode?: string | null;
    extractErrorMessage?: string | null;
    blocks?: Array<{
      ordinal: number;
      blockType: ContentBlockType;
      text: string;
      sourceLocator: Prisma.JsonValue;
    }>;
  }) => {
    const existing = [...versions.values()].filter(
      (v) => v.materialId === params.materialId,
    );
    const maxVersion = existing.reduce(
      (max, v) => Math.max(max, v.versionNumber),
      0,
    );
    const version: StoredVersion = {
      id: randomUUID(),
      materialId: params.materialId,
      versionNumber: params.versionNumber ?? maxVersion + 1,
      status: params.status ?? 'READY',
      checksum: params.checksum ?? `extract-checksum-${randomUUID()}`,
    };
    versions.set(version.id, version);

    const persistedBlocks: StoredBlock[] = [];
    for (const blockInput of params.blocks ?? []) {
      const block: StoredBlock = {
        id: randomUUID(),
        versionId: version.id,
        ordinal: blockInput.ordinal,
        blockType: blockInput.blockType,
        text: blockInput.text,
        sourceLocator: blockInput.sourceLocator,
      };
      blocks.set(block.id, block);
      persistedBlocks.push(block);
    }

    opTimestampSeq += 1;
    const operation: StoredOperation = {
      id: randomUUID(),
      materialId: params.materialId,
      versionId: version.id,
      operationType: 'EXTRACT',
      status:
        version.status === 'READY'
          ? 'SUCCEEDED'
          : version.status === 'PROCESSING'
            ? 'PROCESSING'
            : 'FAILED',
      idempotencyKey: null,
      errorCode: params.extractErrorCode ?? null,
      errorMessage: params.extractErrorMessage ?? null,
      retentionUntil: new Date(Date.now() + 7 * 86400 * 1000),
      createdAt: new Date(Date.now() + opTimestampSeq),
      startedAt: new Date(),
      completedAt: version.status === 'PROCESSING' ? null : new Date(),
    };
    operations.set(operation.id, operation);

    return { version, blocks: persistedBlocks, operation };
  };

  const prisma = {
    owner: {
      findUnique: async (args: {
        where: { id?: string; externalId?: string };
      }) => {
        if (args.where.id) {
          const byId = owners.get(args.where.id);
          return byId ? { ...byId, displayName: null } : null;
        }
        if (args.where.externalId) {
          for (const owner of owners.values()) {
            if (owner.externalId === args.where.externalId) {
              return { ...owner, displayName: null };
            }
          }
        }
        return null;
      },
    },
    studyMaterial: {
      findUnique: async (args: { where: { id: string } }) => {
        const material = materials.get(args.where.id);
        if (!material) {
          return null;
        }
        const owner = owners.get(material.ownerId)!;
        const matSources = [...sources.values()]
          .filter((s) => s.materialId === material.id)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        const matVersions = [...versions.values()]
          .filter((v) => v.materialId === material.id)
          .sort((a, b) => b.versionNumber - a.versionNumber)
          .map((v) => ({
            ...v,
            operations: [...operations.values()]
              .filter((op) => op.versionId === v.id)
              .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
          }));

        return {
          ...material,
          owner: { ...owner, displayName: null },
          permissions: [],
          sources: matSources,
          versions: matVersions,
        };
      },
    },
    materialVersion: {
      findUnique: async (args: { where: { id: string } }) => {
        const version = versions.get(args.where.id);
        if (!version) {
          return null;
        }
        return {
          ...version,
          operations: [...operations.values()]
            .filter((op) => op.versionId === version.id)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
        };
      },
      create: async (args: {
        data: {
          materialId: string;
          versionNumber: number;
          status: MaterialVersionStatus;
          checksum?: string | null;
        };
      }) => {
        const dup = [...versions.values()].find(
          (v) =>
            v.materialId === args.data.materialId &&
            v.versionNumber === args.data.versionNumber,
        );
        if (dup) {
          const err = new Error('Unique version violation') as Error & {
            code: string;
          };
          err.code = 'P2002';
          throw err;
        }
        const version: StoredVersion = {
          id: randomUUID(),
          materialId: args.data.materialId,
          versionNumber: args.data.versionNumber,
          status: args.data.status,
          checksum: args.data.checksum ?? null,
        };
        versions.set(version.id, version);
        return { ...version };
      },
      update: async (args: {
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
        const existing = versions.get(args.where.id);
        if (!existing) {
          throw new Error('Version not found');
        }
        if (args.data.status) {
          existing.status = args.data.status;
        }
        if (args.data.blocks?.create) {
          for (const item of args.data.blocks.create) {
            const block: StoredBlock = {
              id: randomUUID(),
              versionId: existing.id,
              ordinal: item.ordinal,
              blockType: item.blockType,
              text: item.text,
              sourceLocator: item.sourceLocator,
            };
            blocks.set(block.id, block);
          }
        }
        const versionBlocks = [...blocks.values()]
          .filter((b) => b.versionId === existing.id)
          .sort((a, b) => a.ordinal - b.ordinal);
        return {
          ...existing,
          blocks: versionBlocks,
        };
      },
      delete: async (args: { where: { id: string } }) => {
        const existing = versions.get(args.where.id);
        versions.delete(args.where.id);
        return existing ?? null;
      },
    },
    contentBlock: {
      findMany: async (args: {
        where: { versionId: string };
        take?: number;
      }) => {
        const list = [...blocks.values()]
          .filter((b) => b.versionId === args.where.versionId)
          .sort((a, b) => a.ordinal - b.ordinal);
        return args.take !== undefined ? list.slice(0, args.take) : list;
      },
    },
    processingOperation: {
      findUnique: async (args: {
        where: { idempotencyKey?: string; id?: string };
      }) => {
        if (args.where.id) {
          return operations.get(args.where.id) ?? null;
        }
        if (args.where.idempotencyKey) {
          return (
            [...operations.values()].find(
              (op) => op.idempotencyKey === args.where.idempotencyKey,
            ) ?? null
          );
        }
        return null;
      },
      create: async (args: {
        data: {
          materialId: string;
          versionId?: string | null;
          operationType: OperationType;
          status: OperationStatus;
          idempotencyKey?: string | null;
          startedAt?: Date | null;
          retentionUntil?: Date | null;
        };
      }) => {
        if (args.data.idempotencyKey) {
          const dup = [...operations.values()].find(
            (op) => op.idempotencyKey === args.data.idempotencyKey,
          );
          if (dup) {
            const err = new Error('Unique idempotencyKey violation') as Error & {
              code: string;
            };
            err.code = 'P2002';
            throw err;
          }
        }
        opTimestampSeq += 1;
        const operation: StoredOperation = {
          id: randomUUID(),
          materialId: args.data.materialId,
          versionId: args.data.versionId ?? null,
          operationType: args.data.operationType,
          status: args.data.status,
          idempotencyKey: args.data.idempotencyKey ?? null,
          errorCode: null,
          errorMessage: null,
          retentionUntil: args.data.retentionUntil ?? null,
          createdAt: new Date(Date.now() + opTimestampSeq),
          startedAt: args.data.startedAt ?? null,
          completedAt: null,
        };
        operations.set(operation.id, operation);
        return { ...operation };
      },
      update: async (args: {
        where: { id: string };
        data: Partial<StoredOperation>;
      }) => {
        const existing = operations.get(args.where.id);
        if (!existing) {
          throw new Error('Operation not found');
        }
        Object.assign(existing, args.data);
        return { ...existing };
      },
    },
  };

  return {
    prisma,
    owners,
    materials,
    sources,
    versions,
    blocks,
    operations,
    seedMaterial,
    seedExtractionVersion,
  };
}

describe('ContentNormalizationService (SN-09)', () => {
  it('normalizes a persisted PDF extraction version into a new MaterialVersion without overwriting the extraction version', async () => {
    const store = createInMemoryNormalizationStore();
    const { owner, material, documentId } = store.seedMaterial({
      format: 'pdf',
    });
    const extracted = store.seedExtractionVersion({
      materialId: material.id,
      blocks: [
        {
          ordinal: 0,
          blockType: 'TEXT',
          text: 'Unidad 1: Algoritmos de Búsqueda',
          sourceLocator: {
            format: 'pdf',
            page: 1,
            pageCount: 2,
            blockIndexOnPage: 1,
            localizer: 'page:1#block:1',
            locator: 'page 1, block 1',
            kind: 'heading',
            heading: 'Unidad 1: Algoritmos de Búsqueda',
            documentId,
            materialId: material.id,
            versionNumber: 1,
          },
        },
        {
          ordinal: 1,
          blockType: 'TEXT',
          text: 'La búsqueda binaria divide el arreglo ordenado en mitades sucesivas.',
          sourceLocator: {
            format: 'pdf',
            page: 1,
            pageCount: 2,
            blockIndexOnPage: 2,
            localizer: 'page:1#block:2',
            locator: 'page 1, block 2',
            kind: 'paragraph',
            heading: 'Unidad 1: Algoritmos de Búsqueda',
            documentId,
            materialId: material.id,
            versionNumber: 1,
          },
        },
        {
          ordinal: 2,
          blockType: 'TEXT',
          text: 'def binary_search(arr, target):\n    left, right = 0, len(arr) - 1\n    while left <= right:\n        mid = (left + right) // 2\n        if arr[mid] == target:\n            return mid\n    return -1',
          sourceLocator: {
            format: 'pdf',
            page: 2,
            pageCount: 2,
            blockIndexOnPage: 1,
            localizer: 'page:2#block:1',
            locator: 'page 2, block 1',
            kind: 'paragraph',
            heading: 'Unidad 1: Algoritmos de Búsqueda',
            documentId,
            materialId: material.id,
            versionNumber: 1,
          },
        },
        {
          ordinal: 3,
          blockType: 'TEXT',
          text: 'T(n) = T(n/2) + O(1)',
          sourceLocator: {
            format: 'pdf',
            page: 2,
            pageCount: 2,
            blockIndexOnPage: 2,
            localizer: 'page:2#block:2',
            locator: 'page 2, block 2',
            kind: 'paragraph',
            heading: 'Unidad 1: Algoritmos de Búsqueda',
            documentId,
            materialId: material.id,
            versionNumber: 1,
          },
        },
      ],
    });

    const service = new ContentNormalizationService(
      new NormalizationRepository(store.prisma as unknown as PrismaService),
    );

    const result = await service.normalizeMaterialVersion({
      materialId: material.id,
      ownerId: owner.id,
      sourceVersionId: extracted.version.id,
    });

    expect(result.status).toBe('normalized');
    expect(result.deduplicated).toBe(false);
    expect(result.format).toBe('pdf');
    expect(result.materialId).toBe(material.id);
    expect(result.versionNumber).toBe(2);
    expect(result.versionStatus).toBe('READY');
    expect(result.sourceVersionId).toBe(extracted.version.id);
    expect(result.sourceVersionNumber).toBe(1);
    expect(result.operationStatus).toBe('SUCCEEDED');
    expect(result.fragments).toHaveLength(4);

    // Heading, paragraph, code (with indentation & language), formula
    expect(result.fragments[0]).toMatchObject({
      blockType: 'TEXT',
      kind: 'heading',
      level: 1,
      language: 'es',
      materialId: material.id,
      versionId: result.versionId,
      versionNumber: 2,
      sourceVersionId: extracted.version.id,
      sourceVersionNumber: 1,
    });
    expect(result.fragments[2]).toMatchObject({
      blockType: 'CODE',
      kind: 'code',
      language: 'python',
      level: null,
      text: 'def binary_search(arr, target):\n    left, right = 0, len(arr) - 1\n    while left <= right:\n        mid = (left + right) // 2\n        if arr[mid] == target:\n            return mid\n    return -1',
    });
    expect(result.fragments[2]?.sourceLocator).toMatchObject({
      normalized: true,
      format: 'pdf',
      page: 2,
      blockIndexOnPage: 1,
      materialId: material.id,
      versionId: result.versionId,
      versionNumber: 2,
      sourceVersionId: extracted.version.id,
      sourceVersionNumber: 1,
      documentId,
    });
    expect(result.fragments[3]).toMatchObject({
      blockType: 'FORMULA',
      kind: 'math',
      level: null,
      text: 'T(n) = T(n/2) + O(1)',
    });

    // Previous extracted version v1 remains completely untouched
    const v1Blocks = [...store.blocks.values()].filter(
      (b) => b.versionId === extracted.version.id,
    );
    expect(v1Blocks).toHaveLength(4);
    expect(v1Blocks[2]?.blockType).toBe('TEXT');

    // Internal fragment lookup round-trips cleanly
    const view = await service.getNormalizedFragments({
      materialId: material.id,
      ownerId: owner.externalId,
    });
    expect(view.versionId).toBe(result.versionId);
    expect(view.versionNumber).toBe(2);
    expect(view.sourceVersionId).toBe(extracted.version.id);
    expect(view.fragments).toHaveLength(4);
    expect(view.fragments[2]?.blockType).toBe('CODE');
    expect(view.fragments[2]?.language).toBe('python');
  });

  it('normalizes persisted XLSX extraction versions preserving TABLE/FORMULA types, sheet/range/cell locators, and non-recalculation policy', async () => {
    const store = createInMemoryNormalizationStore();
    const { owner, material, documentId } = store.seedMaterial({
      format: 'xlsx',
      subjectId: 'subject-nube',
      periodId: 'period-2026-2',
    });
    const extracted = store.seedExtractionVersion({
      materialId: material.id,
      blocks: [
        {
          ordinal: 0,
          blockType: 'TABLE',
          text: 'A1: Servicio | B1: Costo | C1: Total',
          sourceLocator: {
            format: 'xlsx',
            sheetName: 'Costos',
            sheetIndex: 1,
            sheetCount: 1,
            row: 1,
            rowStart: 1,
            rowEnd: 1,
            columnStart: 'A',
            columnEnd: 'C',
            cell: null,
            cells: ['A1', 'B1', 'C1'],
            range: 'A1:C1',
            sheetRange: 'Costos!A1:C1',
            localizer: 'sheet:Costos!A1:C1',
            locator: 'sheet "Costos", row 1, range A1:C1',
            kind: 'table_row',
            documentId,
            materialId: material.id,
            versionNumber: 1,
            subjectId: 'subject-nube',
            periodId: 'period-2026-2',
          },
        },
        {
          ordinal: 1,
          blockType: 'FORMULA',
          text: '=B2*2 [stored_value: 80]',
          sourceLocator: {
            format: 'xlsx',
            sheetName: 'Costos',
            sheetIndex: 1,
            sheetCount: 1,
            row: 2,
            rowStart: 2,
            rowEnd: 2,
            columnStart: 'C',
            columnEnd: 'C',
            cell: 'C2',
            cells: ['C2'],
            range: 'C2',
            sheetRange: 'Costos!C2',
            localizer: 'sheet:Costos!C2',
            locator: 'sheet "Costos", row 2, cell C2',
            kind: 'formula_cell',
            formulaPolicy: XLSX_FORMULA_POLICY,
            hasCachedValue: true,
            recalculated: false,
            flaggedFormula: false,
            documentId,
            materialId: material.id,
            versionNumber: 1,
            subjectId: 'subject-nube',
            periodId: 'period-2026-2',
          },
        },
      ],
    });

    const service = new ContentNormalizationService(
      new NormalizationRepository(store.prisma as unknown as PrismaService),
    );

    const result = await service.normalizeMaterialVersion({
      materialId: material.id,
      ownerId: owner.id,
    });

    expect(result.status).toBe('normalized');
    expect(result.format).toBe('xlsx');
    expect(result.versionNumber).toBe(2);
    expect(result.sourceVersionId).toBe(extracted.version.id);
    expect(result.fragments).toHaveLength(2);
    expect(result.fragments[0]).toMatchObject({
      blockType: 'TABLE',
      kind: 'table',
      locator: 'sheet:Costos!A1:C1',
    });
    expect(result.fragments[1]).toMatchObject({
      blockType: 'FORMULA',
      kind: 'math',
      language: 'excel',
      text: '=B2*2 [stored_value: 80]',
      locator: 'sheet:Costos!C2',
    });
    expect(result.fragments[1]?.sourceLocator).toMatchObject({
      normalized: true,
      format: 'xlsx',
      sheetName: 'Costos',
      cell: 'C2',
      range: 'C2',
      sheetRange: 'Costos!C2',
      formulaPolicy: XLSX_FORMULA_POLICY,
      hasCachedValue: true,
      recalculated: false,
      materialId: material.id,
      versionId: result.versionId,
      versionNumber: 2,
      sourceVersionId: extracted.version.id,
      sourceVersionNumber: 1,
      subjectId: 'subject-nube',
      periodId: 'period-2026-2',
    });
  });

  it('prevents duplicate normalization across repeated calls, default latest lookup, already-normalized targets, and explicit idempotency keys', async () => {
    const store = createInMemoryNormalizationStore();
    const { owner, material, documentId } = store.seedMaterial({
      format: 'pdf',
    });
    const extracted = store.seedExtractionVersion({
      materialId: material.id,
      blocks: [
        {
          ordinal: 0,
          blockType: 'TEXT',
          text: 'Resumen de redes de computadores y protocolos TCP/IP.',
          sourceLocator: {
            format: 'pdf',
            page: 1,
            pageCount: 1,
            blockIndexOnPage: 1,
            localizer: 'page:1#block:1',
            locator: 'page 1, block 1',
            kind: 'paragraph',
            heading: null,
            documentId,
          },
        },
      ],
    });

    const service = new ContentNormalizationService(
      new NormalizationRepository(store.prisma as unknown as PrismaService),
    );

    const first = await service.normalizeMaterialVersion({
      materialId: material.id,
      ownerId: owner.id,
      sourceVersionId: extracted.version.id,
      idempotencyKey: 'sn09-idem-01',
    });
    expect(first.deduplicated).toBe(false);
    expect(first.versionNumber).toBe(2);
    expect(store.versions.size).toBe(2);

    // Repeat with same explicit idempotency key
    const repeatSameKey = await service.normalizeMaterialVersion({
      materialId: material.id,
      ownerId: owner.id,
      sourceVersionId: extracted.version.id,
      idempotencyKey: 'sn09-idem-01',
    });
    expect(repeatSameKey.deduplicated).toBe(true);
    expect(repeatSameKey.versionId).toBe(first.versionId);
    expect(store.versions.size).toBe(2);

    // Repeat without sourceVersionId (must pick extracted v1, NOT normalized v2, and deduplicate)
    const repeatDefault = await service.normalizeMaterialVersion({
      materialId: material.id,
      ownerId: owner.id,
    });
    expect(repeatDefault.deduplicated).toBe(true);
    expect(repeatDefault.versionId).toBe(first.versionId);
    expect(store.versions.size).toBe(2);

    // Targeting the already-normalized version directly must not duplicate it
    const targetingNormalized = await service.normalizeMaterialVersion({
      materialId: material.id,
      ownerId: owner.id,
      sourceVersionId: first.versionId,
    });
    expect(targetingNormalized.deduplicated).toBe(true);
    expect(targetingNormalized.versionId).toBe(first.versionId);
    expect(store.versions.size).toBe(2);

    // Updating material with a new extraction v3 creates a new normalized v4 without overwriting v2
    const extractedV3 = store.seedExtractionVersion({
      materialId: material.id,
      blocks: [
        {
          ordinal: 0,
          blockType: 'TEXT',
          text: 'Versión actualizada con capa de transporte UDP y QUIC.',
          sourceLocator: {
            format: 'pdf',
            page: 1,
            pageCount: 1,
            blockIndexOnPage: 1,
            localizer: 'page:1#block:1',
            locator: 'page 1, block 1',
            kind: 'paragraph',
            heading: null,
            documentId,
          },
        },
      ],
    });
    expect(extractedV3.version.versionNumber).toBe(3);

    // Reusing old idempotency key with DIFFERENT content must throw 409 Conflict
    await expect(
      service.normalizeMaterialVersion({
        materialId: material.id,
        ownerId: owner.id,
        sourceVersionId: extractedV3.version.id,
        idempotencyKey: 'sn09-idem-01',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    // Normalizing v3 with a fresh run creates v4 and keeps v2 intact
    const normalizedV4 = await service.normalizeMaterialVersion({
      materialId: material.id,
      ownerId: owner.id,
    });
    expect(normalizedV4.deduplicated).toBe(false);
    expect(normalizedV4.versionNumber).toBe(4);
    expect(normalizedV4.sourceVersionId).toBe(extractedV3.version.id);
    expect(store.versions.size).toBe(4);

    const viewV2 = await service.getNormalizedFragments({
      materialId: material.id,
      ownerId: owner.id,
      versionNumber: 2,
    });
    const viewV4 = await service.getNormalizedFragments({
      materialId: material.id,
      ownerId: owner.id,
      versionNumber: 4,
    });
    expect(viewV2.fragments[0]?.text).toContain('TCP/IP');
    expect(viewV4.fragments[0]?.text).toContain('UDP y QUIC');
  });

  it('keeps insufficient content traceable in FAILED versions and operations without overwriting prior READY versions', async () => {
    const store = createInMemoryNormalizationStore();
    const { owner, material, documentId } = store.seedMaterial({
      format: 'pdf',
    });

    // Existing valid extraction & normalization
    store.seedExtractionVersion({
      materialId: material.id,
      blocks: [
        {
          ordinal: 0,
          blockType: 'TEXT',
          text: 'Contenido inicial válido para estudio de computación en la nube.',
          sourceLocator: {
            format: 'pdf',
            page: 1,
            pageCount: 1,
            blockIndexOnPage: 1,
            localizer: 'page:1#block:1',
            locator: 'page 1, block 1',
            kind: 'paragraph',
            heading: null,
            documentId,
          },
        },
      ],
    });

    const service = new ContentNormalizationService(
      new NormalizationRepository(store.prisma as unknown as PrismaService),
    );

    const readyNorm = await service.normalizeMaterialVersion({
      materialId: material.id,
      ownerId: owner.id,
    });
    expect(readyNorm.status).toBe('normalized');
    expect(readyNorm.versionNumber).toBe(2);

    // Subsequent failed extraction due to insufficient content (OCR required)
    const ocrFailedExtract = store.seedExtractionVersion({
      materialId: material.id,
      status: 'FAILED',
      extractErrorCode: 'PDF_OCR_REQUIRED',
      extractErrorMessage:
        'PDF contains image-only pages without extractable digital text',
      blocks: [],
    });
    expect(ocrFailedExtract.version.versionNumber).toBe(3);

    const insufficientNorm = await service.normalizeMaterialVersion({
      materialId: material.id,
      ownerId: owner.id,
      sourceVersionId: ocrFailedExtract.version.id,
    });
    expect(insufficientNorm.status).toBe('insufficient_content');
    expect(insufficientNorm.deduplicated).toBe(false);
    expect(insufficientNorm.versionNumber).toBe(4);
    expect(insufficientNorm.versionStatus).toBe('FAILED');
    expect(insufficientNorm.operationStatus).toBe('FAILED');
    expect(insufficientNorm.requiresReview).toBe(true);
    expect(insufficientNorm.fragments).toEqual([]);
    expect(insufficientNorm.error?.code).toBe('PDF_OCR_REQUIRED');

    // Repeating insufficient-content normalization deduplicates cleanly
    const repeatedInsufficient = await service.normalizeMaterialVersion({
      materialId: material.id,
      ownerId: owner.id,
      sourceVersionId: ocrFailedExtract.version.id,
    });
    expect(repeatedInsufficient.deduplicated).toBe(true);
    expect(repeatedInsufficient.versionId).toBe(insufficientNorm.versionId);
    expect(store.versions.size).toBe(4);

    // Previous READY normalized version (v2) is still intact and returned as latest READY
    const latestReady = await service.getNormalizedFragments({
      materialId: material.id,
      ownerId: owner.id,
    });
    expect(latestReady.versionId).toBe(readyNorm.versionId);
    expect(latestReady.fragments).toHaveLength(1);

    // Also test normalizeExtractionResult with in-memory insufficient PDF result
    const rawInsufficient: RawPdfExtractionResult = {
      status: 'insufficient_content',
      title: 'Sin texto',
      pageCount: 1,
      pages: [],
      blocks: [],
      pagesWithoutText: [1],
      extractedCharCount: 0,
      ocrMarked: false,
      ocrRequired: false,
      requiresReview: true,
      warnings: [],
      error: {
        code: 'PDF_NO_TEXT_CONTENT',
        message: 'PDF contains no extractable text',
      },
    };
    const directInsufficient = await service.normalizeExtractionResult({
      materialId: material.id,
      ownerId: owner.id,
      extractionResult: rawInsufficient,
    });
    expect(directInsufficient.status).toBe('insufficient_content');
    expect(directInsufficient.versionStatus).toBe('FAILED');
    expect(directInsufficient.error?.code).toBe('PDF_NO_TEXT_CONTENT');
    expect(directInsufficient.fragments).toEqual([]);
  });

  it('enforces preconditions (404, 403, 422, 409) strictly', async () => {
    const store = createInMemoryNormalizationStore();
    const service = new ContentNormalizationService(
      new NormalizationRepository(store.prisma as unknown as PrismaService),
    );

    await expect(
      service.normalizeMaterialVersion({ materialId: 'not-a-uuid' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      service.normalizeMaterialVersion({ materialId: randomUUID() }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const active = store.seedMaterial({ format: 'pdf' });
    await expect(
      service.normalizeMaterialVersion({
        materialId: active.material.id,
        ownerId: randomUUID(),
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // No extraction version exists yet -> 422
    await expect(
      service.normalizeMaterialVersion({
        materialId: active.material.id,
        ownerId: active.owner.id,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    // Blank idempotency key -> 422
    await expect(
      service.normalizeMaterialVersion({
        materialId: active.material.id,
        ownerId: active.owner.id,
        idempotencyKey: '   ',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    // Source version in PROCESSING state -> 409
    const processingVer = store.seedExtractionVersion({
      materialId: active.material.id,
      status: 'PROCESSING',
    });
    await expect(
      service.normalizeMaterialVersion({
        materialId: active.material.id,
        ownerId: active.owner.id,
        sourceVersionId: processingVer.version.id,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    // Revoked material -> 422
    const revoked = store.seedMaterial({ status: 'REVOKED' });
    await expect(
      service.normalizeMaterialVersion({
        materialId: revoked.material.id,
        ownerId: revoked.owner.id,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });
});

// ---- Synthetic PDF & XLSX builders for PostgreSQL integration tests ----

function buildSyntheticPdf(
  pages: Array<{ contentStream?: string; hasImageXObject?: boolean }>,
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

    const contentId = alloc();
    const streamText =
      page.contentStream ??
      (imageId !== null ? 'q 500 0 0 700 50 50 cm /Im1 Do Q' : '');
    const streamBytes = Buffer.from(streamText, 'latin1');
    objects.push({
      id: contentId,
      body: Buffer.concat([
        Buffer.from(`<< /Length ${streamBytes.length} >>\nstream\n`, 'latin1'),
        streamBytes,
        Buffer.from('\nendstream', 'latin1'),
      ]),
    });

    const xObj = imageId !== null ? ` /XObject << /Im1 ${imageId} 0 R >>` : '';
    objects.push({
      id: pageId,
      body: Buffer.from(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${regularFontId} 0 R /F2 ${boldFontId} 0 R >>${xObj} >> /Contents ${contentId} 0 R >>`,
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
  let offset = chunks[0]!.length;

  for (const obj of objects) {
    offsets[obj.id] = offset;
    const header = Buffer.from(`${obj.id} 0 obj\n`, 'latin1');
    const footer = Buffer.from('\nendobj\n', 'latin1');
    chunks.push(header, obj.body, footer);
    offset += header.length + obj.body.length + footer.length;
  }

  const xrefOffset = offset;
  const xref = ['xref', `0 ${nextId}`, '0000000000 65535 f '];
  for (let id = 1; id < nextId; id += 1) {
    xref.push(`${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n `);
  }
  const infoTrailer = infoId !== null ? ` /Info ${infoId} 0 R` : '';
  chunks.push(
    Buffer.from(
      `${xref.join('\n')}\ntrailer\n<< /Size ${nextId} /Root ${catalogId} 0 R${infoTrailer} >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
      'latin1',
    ),
  );
  return Buffer.concat(chunks);
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildSyntheticXlsx(spec: {
  sheets: Array<{ name: string; sheetDataXml: string; dimension?: string }>;
  sharedStrings?: string[];
}): Buffer {
  const entries: Array<{ name: string; content: string }> = [];
  const sheetNodes: string[] = [];
  const relNodes: string[] = [];
  const overrides: string[] = [
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
  ];

  spec.sheets.forEach((sheet, idx) => {
    const num = idx + 1;
    sheetNodes.push(
      `<sheet name="${sheet.name}" sheetId="${num}" r:id="rId${num}"/>`,
    );
    relNodes.push(
      `<Relationship Id="rId${num}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${num}.xml"/>`,
    );
    overrides.push(
      `<Override PartName="/xl/worksheets/sheet${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    );
    const dim = sheet.dimension ? `<dimension ref="${sheet.dimension}"/>` : '';
    entries.push({
      name: `xl/worksheets/sheet${num}.xml`,
      content: `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${dim}<sheetData>${sheet.sheetDataXml}</sheetData></worksheet>`,
    });
  });

  if (spec.sharedStrings) {
    const sstId = `rId${spec.sheets.length + 1}`;
    relNodes.push(
      `<Relationship Id="${sstId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`,
    );
    overrides.push(
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>',
    );
    entries.push({
      name: 'xl/sharedStrings.xml',
      content: `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${spec.sharedStrings.length}" uniqueCount="${spec.sharedStrings.length}">${spec.sharedStrings.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`,
    });
  }

  entries.push(
    {
      name: '[Content_Types].xml',
      content: `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.join('')}</Types>`,
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    },
    {
      name: 'xl/workbook.xml',
      content: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetNodes.join('')}</sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${relNodes.join('')}</Relationships>`,
    },
  );

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.from(entry.content, 'utf8');
    const dataBuf = deflateRawSync(rawBuf);
    const sum = crc32(rawBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    localParts.push(local, nameBuf, dataBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(sum, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + dataBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite(
  'ContentNormalizationService PostgreSQL integration (SN-09)',
  () => {
    it(
      'normalizes real PDF extraction versions with non-overwriting versioning, deduplication, and traceable insufficient content',
      async () => {
        const moduleFixture = await Test.createTestingModule({
          imports: [SyncnotesModule],
        }).compile();

        const prisma = moduleFixture.get(PrismaService);
        const pdfExtraction = moduleFixture.get(PdfExtractionService);
        const normalizationService = moduleFixture.get(
          ContentNormalizationService,
        );

        let ownerId: string | null = null;
        let materialId: string | null = null;

        try {
          const owner = await prisma.owner.create({
            data: { externalId: `sn09-pdf-owner-${randomUUID()}` },
          });
          ownerId = owner.id;
          const documentId = `sn09-pdf-doc-${randomUUID()}`;

          const material = await prisma.studyMaterial.create({
            data: {
              ownerId: owner.id,
              subjectId: 'subject-calculo-1',
              periodId: 'period-2026-2',
              title: 'Apuntes Cálculo SN-09',
              visibility: 'PRIVATE',
              sources: {
                create: {
                  sourceType: 'EXTERNAL_REFERENCE',
                  reference: documentId,
                  label: 'pdf',
                  metadata: {
                    purpose: 'study',
                    fileName: 'calculo-sn09.pdf',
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
          materialId = material.id;

          // v1: Extract PDF with heading, prose, SQL code, and formula
          const pdfV1 = buildSyntheticPdf(
            [
              {
                contentStream: [
                  'BT /F2 18 Tf 72 720 Td (Capitulo 1 Limites y Consultas) Tj ET',
                  'BT /F1 12 Tf 72 680 Td (El limite de una funcion describe el valor cuando la variable se aproxima.) Tj ET',
                  'BT /F1 12 Tf 72 620 Td (SELECT id, title FROM study_materials WHERE status = \'ACTIVE\';) Tj ET',
                  'BT /F1 12 Tf 72 560 Td (f(x) = x^2 + 2*x + 1) Tj ET',
                ].join('\n'),
              },
            ],
            'Apuntes Calculo',
          );

          const extractV1 = await pdfExtraction.extractMaterialPdf({
            materialId: material.id,
            ownerId: owner.id,
            content: pdfV1,
          });
          expect(extractV1.status).toBe('extracted');
          expect(extractV1.versionNumber).toBe(1);

          // v2: Normalize v1
          const normV2 = await normalizationService.normalizeMaterialVersion({
            materialId: material.id,
            ownerId: owner.id,
            sourceVersionId: extractV1.versionId,
          });
          expect(normV2.status).toBe('normalized');
          expect(normV2.deduplicated).toBe(false);
          expect(normV2.versionNumber).toBe(2);
          expect(normV2.versionStatus).toBe('READY');
          expect(normV2.operationStatus).toBe('SUCCEEDED');
          expect(normV2.sourceVersionId).toBe(extractV1.versionId);
          expect(normV2.sourceVersionNumber).toBe(1);
          expect(normV2.fragments.length).toBeGreaterThanOrEqual(4);

          const headingFrag = normV2.fragments.find(
            (f) => f.kind === 'heading',
          );
          const codeFrag = normV2.fragments.find((f) => f.blockType === 'CODE');
          const formulaFrag = normV2.fragments.find(
            (f) => f.blockType === 'FORMULA',
          );

          expect(headingFrag).toBeDefined();
          expect(headingFrag?.level).toBe(1);
          expect(codeFrag).toBeDefined();
          expect(codeFrag?.kind).toBe('code');
          expect(codeFrag?.language).toBe('sql');
          expect(formulaFrag).toBeDefined();
          expect(formulaFrag?.kind).toBe('math');

          // Duplicate normalization must NOT create a new version or extra blocks
          const normV2Dup = await normalizationService.normalizeMaterialVersion(
            {
              materialId: material.id,
              ownerId: owner.id,
            },
          );
          expect(normV2Dup.deduplicated).toBe(true);
          expect(normV2Dup.versionId).toBe(normV2.versionId);

          // v3: Extract updated PDF, v4: Normalize -> preserves v1 & v2 untouched
          const pdfV3 = buildSyntheticPdf([
            {
              contentStream: [
                'BT /F2 18 Tf 72 720 Td (Capitulo 2 Derivadas) Tj ET',
                'BT /F1 12 Tf 72 680 Td (La derivada representa la tasa de cambio instantanea de la funcion.) Tj ET',
              ].join('\n'),
            },
          ]);
          const extractV3 = await pdfExtraction.extractMaterialPdf({
            materialId: material.id,
            ownerId: owner.id,
            content: pdfV3,
          });
          expect(extractV3.versionNumber).toBe(3);

          const normV4 = await normalizationService.normalizeMaterialVersion({
            materialId: material.id,
            ownerId: owner.id,
          });
          expect(normV4.deduplicated).toBe(false);
          expect(normV4.versionNumber).toBe(4);
          expect(normV4.sourceVersionId).toBe(extractV3.versionId);

          // v5: Extract image-only PDF (insufficient content), v6: Normalize -> traceable FAILED
          const imageOnlyPdf = buildSyntheticPdf([{ hasImageXObject: true }]);
          const extractV5 = await pdfExtraction.extractMaterialPdf({
            materialId: material.id,
            ownerId: owner.id,
            content: imageOnlyPdf,
          });
          expect(extractV5.status).toBe('insufficient_content');
          expect(extractV5.versionNumber).toBe(5);

          const normV6 = await normalizationService.normalizeMaterialVersion({
            materialId: material.id,
            ownerId: owner.id,
            sourceVersionId: extractV5.versionId,
          });
          expect(normV6.status).toBe('insufficient_content');
          expect(normV6.versionNumber).toBe(6);
          expect(normV6.versionStatus).toBe('FAILED');
          expect(normV6.operationStatus).toBe('FAILED');
          expect(normV6.requiresReview).toBe(true);
          expect(normV6.fragments).toEqual([]);
          expect(normV6.error?.code).toBe('PDF_OCR_REQUIRED');

          // Repeating insufficient-content normalization deduplicates
          const normV6Dup = await normalizationService.normalizeMaterialVersion(
            {
              materialId: material.id,
              ownerId: owner.id,
              sourceVersionId: extractV5.versionId,
            },
          );
          expect(normV6Dup.deduplicated).toBe(true);
          expect(normV6Dup.versionId).toBe(normV6.versionId);

          // Verify PostgreSQL state directly
          const persisted = await prisma.studyMaterial.findUnique({
            where: { id: material.id },
            include: {
              versions: {
                orderBy: { versionNumber: 'asc' },
                include: { blocks: { orderBy: { ordinal: 'asc' } } },
              },
              operations: {
                where: { operationType: 'NORMALIZE' },
                orderBy: { createdAt: 'asc' },
              },
            },
          });

          expect(persisted?.versions).toHaveLength(6);
          expect(persisted?.versions[1]?.status).toBe('READY');
          expect(persisted?.versions[3]?.status).toBe('READY');
          expect(persisted?.versions[5]?.status).toBe('FAILED');
          expect(persisted?.versions[5]?.blocks).toHaveLength(0);
          expect(persisted?.operations).toHaveLength(3);
          expect(persisted?.operations[0]?.status).toBe('SUCCEEDED');
          expect(persisted?.operations[1]?.status).toBe('SUCCEEDED');
          expect(persisted?.operations[2]?.status).toBe('FAILED');
          expect(persisted?.operations[2]?.errorCode).toBe('PDF_OCR_REQUIRED');

          // Verify persisted code block sourceLocator in PostgreSQL
          const persistedCodeBlock = persisted?.versions[1]?.blocks.find(
            (b) => b.blockType === 'CODE',
          );
          expect(persistedCodeBlock?.sourceLocator).toMatchObject({
            normalized: true,
            format: 'pdf',
            page: 1,
            kind: 'code',
            language: 'sql',
            level: null,
            materialId: material.id,
            versionId: normV2.versionId,
            versionNumber: 2,
            sourceVersionId: extractV1.versionId,
            sourceVersionNumber: 1,
            documentId,
          });
        } finally {
          if (materialId) {
            await prisma.studyMaterial
              .delete({ where: { id: materialId } })
              .catch(() => undefined);
          }
          if (ownerId) {
            await prisma.owner
              .delete({ where: { id: ownerId } })
              .catch(() => undefined);
          }
          await moduleFixture.close();
        }
      },
      15_000,
    );

    it(
      'normalizes real XLSX extraction versions preserving TABLE/FORMULA types, sheet/range/cell locators, deduplication, and empty workbook traceability',
      async () => {
        const moduleFixture = await Test.createTestingModule({
          imports: [SyncnotesModule],
        }).compile();

        const prisma = moduleFixture.get(PrismaService);
        const xlsxExtraction = moduleFixture.get(XlsxExtractionService);
        const normalizationService = moduleFixture.get(
          ContentNormalizationService,
        );

        let ownerId: string | null = null;
        let materialId: string | null = null;

        try {
          const owner = await prisma.owner.create({
            data: { externalId: `sn09-xlsx-owner-${randomUUID()}` },
          });
          ownerId = owner.id;
          const documentId = `sn09-xlsx-doc-${randomUUID()}`;

          const material = await prisma.studyMaterial.create({
            data: {
              ownerId: owner.id,
              subjectId: 'subject-computacion-nube',
              periodId: 'period-2026-2',
              title: 'Presupuesto Cloud SN-09',
              visibility: 'PRIVATE',
              sources: {
                create: {
                  sourceType: 'EXTERNAL_REFERENCE',
                  reference: documentId,
                  label: 'xlsx',
                  metadata: {
                    purpose: 'study',
                    fileName: 'presupuesto-sn09.xlsx',
                    fileSize: 8192,
                    format: 'xlsx',
                    mediaType:
                      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    extension: '.xlsx',
                    declaredMetadata: null,
                  },
                },
              },
            },
          });
          materialId = material.id;

          const workbook = buildSyntheticXlsx({
            sharedStrings: ['Servicio', 'Mensual', 'Anual', 'Kubernetes'],
            sheets: [
              {
                name: 'Costos',
                dimension: 'A1:C2',
                sheetDataXml: [
                  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>',
                  '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>50</v></c><c r="C2"><f>B2*12</f><v>600</v></c></row>',
                ].join(''),
              },
            ],
          });

          const extractV1 = await xlsxExtraction.extractMaterialXlsx({
            materialId: material.id,
            ownerId: owner.id,
            content: workbook,
          });
          expect(extractV1.status).toBe('extracted');
          expect(extractV1.versionNumber).toBe(1);

          const normV2 = await normalizationService.normalizeMaterialVersion({
            materialId: material.id,
            ownerId: owner.id,
          });
          expect(normV2.status).toBe('normalized');
          expect(normV2.deduplicated).toBe(false);
          expect(normV2.versionNumber).toBe(2);
          expect(normV2.fragments).toHaveLength(3);
          expect(normV2.fragments[0]?.blockType).toBe('TABLE');
          expect(normV2.fragments[2]?.blockType).toBe('FORMULA');
          expect(normV2.fragments[2]?.kind).toBe('math');
          expect(normV2.fragments[2]?.language).toBe('excel');
          expect(normV2.fragments[2]?.sourceLocator).toMatchObject({
            normalized: true,
            format: 'xlsx',
            sheetName: 'Costos',
            cell: 'C2',
            range: 'C2',
            sheetRange: 'Costos!C2',
            formulaPolicy: XLSX_FORMULA_POLICY,
            hasCachedValue: true,
            recalculated: false,
            materialId: material.id,
            versionId: normV2.versionId,
            versionNumber: 2,
            sourceVersionId: extractV1.versionId,
            sourceVersionNumber: 1,
            subjectId: 'subject-computacion-nube',
            periodId: 'period-2026-2',
            documentId,
          });

          // Duplicate normalization returns v2
          const normDup = await normalizationService.normalizeMaterialVersion({
            materialId: material.id,
            ownerId: owner.id,
          });
          expect(normDup.deduplicated).toBe(true);
          expect(normDup.versionId).toBe(normV2.versionId);

          // Empty XLSX extraction -> traceable insufficient content without overwriting v2
          const emptyWorkbook = buildSyntheticXlsx({
            sheets: [{ name: 'Vacia', sheetDataXml: '' }],
          });
          const extractV3 = await xlsxExtraction.extractMaterialXlsx({
            materialId: material.id,
            ownerId: owner.id,
            content: emptyWorkbook,
          });
          expect(extractV3.status).toBe('insufficient_content');
          expect(extractV3.versionNumber).toBe(3);

          const normV4 = await normalizationService.normalizeMaterialVersion({
            materialId: material.id,
            ownerId: owner.id,
            sourceVersionId: extractV3.versionId,
          });
          expect(normV4.status).toBe('insufficient_content');
          expect(normV4.versionNumber).toBe(4);
          expect(normV4.versionStatus).toBe('FAILED');
          expect(normV4.error?.code).toBe('XLSX_NO_CONTENT');

          // Latest READY fragments still come from v2
          const view = await normalizationService.getNormalizedFragments({
            materialId: material.id,
            ownerId: owner.id,
          });
          expect(view.versionId).toBe(normV2.versionId);
          expect(view.fragments).toHaveLength(3);
        } finally {
          if (materialId) {
            await prisma.studyMaterial
              .delete({ where: { id: materialId } })
              .catch(() => undefined);
          }
          if (ownerId) {
            await prisma.owner
              .delete({ where: { id: ownerId } })
              .catch(() => undefined);
          }
          await moduleFixture.close();
        }
      },
      15_000,
    );
  },
);
