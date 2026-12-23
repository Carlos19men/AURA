import { randomUUID } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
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
import { PrismaService } from '../infrastructure/prisma.service.js';
import { ExtractionRepository } from '../infrastructure/persistence/extraction.repository.js';
import { SyncnotesModule } from '../syncnotes.module.js';
import { XlsxExtractionService } from './xlsx-extraction.service.js';
import {
  SYNCNOTES_XLSX_DOCUMENT_READER,
  XLSX_FORMULA_POLICY,
  XlsxDocumentReader,
} from '../domain/xlsx-extraction.types.js';

interface ZipEntrySpec {
  name: string;
  content: string | Buffer;
  compress?: boolean;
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

function buildZipBuffer(entries: ZipEntrySpec[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.content)
      ? entry.content
      : Buffer.from(entry.content, 'utf8');
    const useDeflate = entry.compress ?? true;
    const dataBuf = useDeflate ? deflateRawSync(rawBuf) : rawBuf;
    const method = useDeflate ? 8 : 0;
    const checksum = crc32(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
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

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildTestXlsx(spec: {
  sheets: Array<{ name: string; sheetDataXml: string; dimension?: string }>;
  sharedStrings?: string[];
  coreTitle?: string;
  extraEntries?: ZipEntrySpec[];
}): Buffer {
  const sheetNodes: string[] = [];
  const relNodes: string[] = [];
  const overrides: string[] = [
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
  ];
  const entries: ZipEntrySpec[] = [];

  spec.sheets.forEach((sheet, idx) => {
    const num = idx + 1;
    sheetNodes.push(
      `<sheet name="${escapeXml(sheet.name)}" sheetId="${num}" r:id="rId${num}"/>`,
    );
    relNodes.push(
      `<Relationship Id="rId${num}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${num}.xml"/>`,
    );
    overrides.push(
      `<Override PartName="/xl/worksheets/sheet${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    );
    const dim = sheet.dimension
      ? `<dimension ref="${escapeXml(sheet.dimension)}"/>`
      : '';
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
      content: `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${spec.sharedStrings.length}" uniqueCount="${spec.sharedStrings.length}">${spec.sharedStrings.map((s) => `<si><t>${escapeXml(s)}</t></si>`).join('')}</sst>`,
    });
  }

  if (spec.coreTitle) {
    entries.push({
      name: 'docProps/core.xml',
      content: `<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(spec.coreTitle)}</dc:title></cp:coreProperties>`,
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
      content: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relNodes.join('')}</Relationships>`,
    },
    ...(spec.extraEntries ?? []),
  );

  return buildZipBuffer(entries);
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

function createInMemoryXlsxStore() {
  const owners = new Map<string, StoredOwner>();
  const materials = new Map<string, StoredMaterial>();
  const sources = new Map<string, StoredSource>();
  const versions = new Map<string, StoredVersion>();
  const blocks = new Map<string, StoredBlock>();
  const operations = new Map<string, StoredOperation>();

  const seedXlsxMaterial = (overrides?: {
    ownerExternalId?: string;
    documentId?: string;
    subjectId?: string;
    periodId?: string;
    title?: string;
    status?: MaterialStatus;
    format?: string;
    mediaType?: string;
    extension?: string;
    fileName?: string;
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
      subjectId: overrides?.subjectId ?? 'subject-calculo-1',
      periodId: overrides?.periodId ?? 'period-2026-1',
      title: overrides?.title ?? 'Ejercicios de Calculo I',
      status: overrides?.status ?? 'ACTIVE',
    };
    materials.set(material.id, material);

    const format = overrides?.format ?? 'xlsx';
    if (!overrides?.omitSource) {
      const source: StoredSource = {
        id: randomUUID(),
        materialId: material.id,
        reference: overrides?.documentId ?? `doc-xlsx-${randomUUID()}`,
        label: overrides?.label === undefined ? format : overrides.label,
        metadata: {
          purpose: 'course_material',
          fileName:
            overrides?.fileName ??
            (format === 'xlsx' ? 'ejercicios.xlsx' : `archivo.${format}`),
          fileSize: 8192,
          format,
          mediaType:
            overrides?.mediaType ??
            (format === 'xlsx'
              ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
              : format === 'pdf'
                ? 'application/pdf'
                : 'application/vnd.ms-excel'),
          extension: overrides?.extension ?? `.${format}`,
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

  return { prisma, seedXlsxMaterial, versions, blocks, operations };
}

describe('XlsxExtractionService (SN-08)', () => {
  it('extracts multi-sheet XLSX, persists version, TABLE/FORMULA blocks with sourceLocator, and preserves subject/period association', async () => {
    const store = createInMemoryXlsxStore();
    const { owner, material } = store.seedXlsxMaterial({
      documentId: 'doc-xlsx-multi-01',
      subjectId: 'subject-algebra-lineal',
      periodId: 'period-2026-2',
      title: 'Laboratorio Matrices',
    });
    const service = new XlsxExtractionService(
      new ExtractionRepository(store.prisma as unknown as PrismaService),
    );

    const workbook = buildTestXlsx({
      coreTitle: 'Guia Matrices 2026',
      sharedStrings: ['Estudiante', 'Nota 1', 'Promedio', 'Carlos', 'Resumen'],
      sheets: [
        {
          name: 'Notas',
          dimension: 'A1:D3',
          sheetDataXml: [
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1"/><c r="D1" t="s"><v>2</v></c></row>',
            '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>19</v></c><c r="C2"/><c r="D2"><f>AVERAGE(B2:C2)</f><v>19</v></c></row>',
          ].join(''),
        },
        {
          name: 'Resumen General',
          dimension: 'A1:B1',
          sheetDataXml:
            '<row r="1"><c r="A1" t="s"><v>4</v></c><c r="B1"><f>COUNT(Notas!A2:A2)</f></c></row>',
        },
      ],
    });

    const result = await service.extractMaterialXlsx({
      materialId: material.id,
      ownerId: owner.externalId,
      content: workbook,
    });

    expect(result.status).toBe('extracted');
    expect(result.materialId).toBe(material.id);
    expect(result.subjectId).toBe('subject-algebra-lineal');
    expect(result.periodId).toBe('period-2026-2');
    expect(result.documentId).toBe('doc-xlsx-multi-01');
    expect(result.versionNumber).toBe(1);
    expect(result.versionStatus).toBe('READY');
    expect(result.operationStatus).toBe('SUCCEEDED');
    expect(result.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.title).toBe('Guia Matrices 2026');
    expect(result.formulaPolicy).toBe(XLSX_FORMULA_POLICY);
    expect(result.sheetCount).toBe(2);
    expect(result.totalFormulas).toBe(2);
    expect(result.requiresReview).toBe(true);
    expect(result.warnings).toEqual([
      expect.objectContaining({
        code: 'XLSX_FORMULA_WITHOUT_CACHED_VALUE',
        cells: ["'Resumen General'!B1"],
      }),
    ]);

    // 3 TABLE rows + 2 FORMULA cells = 5 blocks
    expect(result.blocks).toHaveLength(5);

    expect(result.blocks[1]).toMatchObject({
      ordinal: 1,
      blockType: 'TABLE',
      text: 'A2: Carlos | B2: 19 | D2: 19',
      sourceLocator: {
        format: 'xlsx',
        sheetName: 'Notas',
        sheetIndex: 1,
        sheetCount: 2,
        row: 2,
        cells: ['A2', 'B2', 'D2'],
        range: 'A2:D2',
        sheetRange: 'Notas!A2:D2',
        localizer: 'sheet:Notas!A2:D2',
        documentId: 'doc-xlsx-multi-01',
        materialId: material.id,
        versionNumber: 1,
        subjectId: 'subject-algebra-lineal',
        periodId: 'period-2026-2',
      },
    });

    expect(result.blocks[2]).toMatchObject({
      ordinal: 2,
      blockType: 'FORMULA',
      text: '=AVERAGE(B2:C2) [stored_value: 19]',
      sourceLocator: {
        format: 'xlsx',
        sheetName: 'Notas',
        row: 2,
        cell: 'D2',
        cells: ['D2'],
        range: 'D2',
        sheetRange: 'Notas!D2',
        formulaPolicy: 'stored_value_no_recalculation',
        hasCachedValue: true,
        recalculated: false,
        materialId: material.id,
        versionNumber: 1,
        subjectId: 'subject-algebra-lineal',
        periodId: 'period-2026-2',
      },
    });

    expect(result.blocks[4]).toMatchObject({
      ordinal: 4,
      blockType: 'FORMULA',
      text: '=COUNT(Notas!A2:A2) [stored_value: unavailable]',
      sourceLocator: {
        sheetName: 'Resumen General',
        cell: 'B1',
        sheetRange: "'Resumen General'!B1",
        hasCachedValue: false,
        recalculated: false,
        subjectId: 'subject-algebra-lineal',
        periodId: 'period-2026-2',
      },
    });

    expect(store.operations.get(result.operationId)).toMatchObject({
      materialId: material.id,
      versionId: result.versionId,
      operationType: 'EXTRACT',
      status: 'SUCCEEDED',
      errorCode: null,
      errorMessage: null,
    });
  });

  it('creates sequential versions without overwriting previous version blocks', async () => {
    const store = createInMemoryXlsxStore();
    const { owner, material } = store.seedXlsxMaterial();
    const service = new XlsxExtractionService(
      new ExtractionRepository(store.prisma as unknown as PrismaService),
    );

    const v1 = await service.extractMaterialXlsx({
      materialId: material.id,
      ownerId: owner.id,
      content: buildTestXlsx({
        sheets: [
          {
            name: 'Datos',
            sheetDataXml: '<row r="1"><c r="A1"><v>100</v></c></row>',
          },
        ],
      }),
    });
    const v2 = await service.extractMaterialXlsx({
      materialId: material.id,
      ownerId: owner.id,
      content: buildTestXlsx({
        sheets: [
          {
            name: 'Datos',
            sheetDataXml: '<row r="1"><c r="A1"><v>200</v></c></row>',
          },
        ],
      }),
    });

    expect(v1.versionNumber).toBe(1);
    expect(v2.versionNumber).toBe(2);
    expect(v1.versionId).not.toBe(v2.versionId);
    expect(v1.blocks[0]?.sourceLocator.versionNumber).toBe(1);
    expect(v2.blocks[0]?.sourceLocator.versionNumber).toBe(2);
    expect(store.versions.size).toBe(2);
    expect(store.blocks.size).toBe(2);
  });

  it('reads XLSX content from an injected decoupled XlsxDocumentReader and wires cleanly via SyncnotesModule', async () => {
    const store = createInMemoryXlsxStore();
    const { owner, material } = store.seedXlsxMaterial({
      documentId: 'doc-xlsx-reader-01',
      subjectId: 'subject-redes',
      periodId: 'period-2026-1',
    });

    const readXlsxMock = vi.fn().mockResolvedValue({
      content: buildTestXlsx({
        sheets: [
          {
            name: 'Subredes',
            sheetDataXml:
              '<row r="1"><c r="A1" t="inlineStr"><is><t>10.0.0.0/24</t></is></c></row>',
          },
        ],
      }),
    });
    const reader: XlsxDocumentReader = { readXlsx: readXlsxMock };

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .overrideProvider(SYNCNOTES_XLSX_DOCUMENT_READER)
      .useValue(reader)
      .compile();

    try {
      const service = moduleFixture.get(XlsxExtractionService);
      const result = await service.extractMaterialXlsx({
        materialId: material.id,
        ownerId: owner.id,
      });

      expect(readXlsxMock).toHaveBeenCalledWith({
        documentId: 'doc-xlsx-reader-01',
        ownerId: owner.id,
        materialId: material.id,
      });
      expect(result.status).toBe('extracted');
      expect(result.subjectId).toBe('subject-redes');
      expect(result.periodId).toBe('period-2026-1');
      expect(result.blocks).toHaveLength(1);
      expect(result.blocks[0]?.text).toBe('A1: 10.0.0.0/24');
    } finally {
      await moduleFixture.close();
    }
  });

  it('records FAILED version and EXTRACT operation for macros, legacy .xls binary, empty workbooks, corrupt bytes, and unavailable reader', async () => {
    const store = createInMemoryXlsxStore();
    const { owner, material } = store.seedXlsxMaterial({
      documentId: 'doc-xlsx-failures',
      subjectId: 'subject-bd-1',
      periodId: 'period-2026-1',
    });
    const service = new XlsxExtractionService(
      new ExtractionRepository(store.prisma as unknown as PrismaService),
    );

    const macroResult = await service.extractMaterialXlsx({
      materialId: material.id,
      ownerId: owner.id,
      content: buildTestXlsx({
        sheets: [
          {
            name: 'Hoja1',
            sheetDataXml: '<row r="1"><c r="A1"><v>1</v></c></row>',
          },
        ],
        extraEntries: [
          { name: 'xl/vbaProject.bin', content: Buffer.from('VBA-BYTES') },
        ],
      }),
    });
    expect(macroResult).toMatchObject({
      status: 'failed',
      versionNumber: 1,
      versionStatus: 'FAILED',
      operationStatus: 'FAILED',
      subjectId: 'subject-bd-1',
      periodId: 'period-2026-1',
      blocks: [],
      error: { code: 'XLSX_MACROS_NOT_ALLOWED' },
    });

    const legacyXlsResult = await service.extractMaterialXlsx({
      materialId: material.id,
      ownerId: owner.id,
      content: Buffer.concat([
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
        Buffer.from('legacy-xls-stream'),
      ]),
    });
    expect(legacyXlsResult).toMatchObject({
      status: 'failed',
      versionNumber: 2,
      versionStatus: 'FAILED',
      operationStatus: 'FAILED',
      error: { code: 'XLSX_LEGACY_XLS_NOT_SUPPORTED' },
    });

    const emptyResult = await service.extractMaterialXlsx({
      materialId: material.id,
      ownerId: owner.id,
      content: buildTestXlsx({
        sheets: [{ name: 'Vacia', sheetDataXml: '' }],
      }),
    });
    expect(emptyResult).toMatchObject({
      status: 'insufficient_content',
      versionNumber: 3,
      versionStatus: 'FAILED',
      operationStatus: 'FAILED',
      requiresReview: true,
      blocks: [],
      error: { code: 'XLSX_NO_CONTENT' },
    });

    const corruptResult = await service.extractMaterialXlsx({
      materialId: material.id,
      ownerId: owner.id,
      content: Buffer.from('corrupt-not-xlsx'),
    });
    expect(corruptResult).toMatchObject({
      status: 'failed',
      versionNumber: 4,
      versionStatus: 'FAILED',
      operationStatus: 'FAILED',
      error: { code: 'XLSX_CORRUPT' },
    });

    const unavailableResult = await service.extractMaterialXlsx({
      materialId: material.id,
      ownerId: owner.id,
    });
    expect(unavailableResult).toMatchObject({
      status: 'failed',
      versionNumber: 5,
      versionStatus: 'FAILED',
      operationStatus: 'FAILED',
      error: { code: 'XLSX_DOCUMENT_UNAVAILABLE' },
    });

    expect(store.blocks.size).toBe(0);
    expect(store.operations.size).toBe(5);
  });

  it('enforces material preconditions (404, 403, revoked, PDF, legacy .xls metadata, .xlsm/hasMacros, missing subject/period)', async () => {
    const store = createInMemoryXlsxStore();
    const service = new XlsxExtractionService(
      new ExtractionRepository(store.prisma as unknown as PrismaService),
    );

    await expect(
      service.extractMaterialXlsx({ materialId: 'not-a-uuid' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      service.extractMaterialXlsx({ materialId: randomUUID() }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const active = store.seedXlsxMaterial();
    await expect(
      service.extractMaterialXlsx({
        materialId: active.material.id,
        ownerId: randomUUID(),
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const revoked = store.seedXlsxMaterial({ status: 'REVOKED' });
    await expect(
      service.extractMaterialXlsx({
        materialId: revoked.material.id,
        ownerId: revoked.owner.id,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    const pdfMaterial = store.seedXlsxMaterial({ format: 'pdf' });
    await expect(
      service.extractMaterialXlsx({
        materialId: pdfMaterial.material.id,
        ownerId: pdfMaterial.owner.id,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    const legacyXlsMaterial = store.seedXlsxMaterial({
      format: 'xls',
      extension: '.xls',
      mediaType: 'application/vnd.ms-excel',
      fileName: 'legacy.xls',
    });
    await expect(
      service.extractMaterialXlsx({
        materialId: legacyXlsMaterial.material.id,
        ownerId: legacyXlsMaterial.owner.id,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    const macroMetadataMaterial = store.seedXlsxMaterial({
      declaredMetadata: { hasMacros: true },
    });
    await expect(
      service.extractMaterialXlsx({
        materialId: macroMetadataMaterial.material.id,
        ownerId: macroMetadataMaterial.owner.id,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    const missingSubject = store.seedXlsxMaterial({ subjectId: '   ' });
    await expect(
      service.extractMaterialXlsx({
        materialId: missingSubject.material.id,
        ownerId: missingSubject.owner.id,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });
});

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite('XlsxExtractionService PostgreSQL integration (SN-08)', () => {
  it(
    'persists READY XLSX versions with TABLE/FORMULA blocks, sourceLocator, subject/period traceability, and FAILED versions for macros/corrupt/empty',
    async () => {
      const moduleFixture = await Test.createTestingModule({
        imports: [SyncnotesModule],
      }).compile();

      const prisma = moduleFixture.get(PrismaService);
      const extractionService = moduleFixture.get(XlsxExtractionService);

      try {
        const owner = await prisma.owner.create({
          data: { externalId: `sn08-owner-${randomUUID()}` },
        });
        const documentId = `sn08-doc-${randomUUID()}`;
        const material = await prisma.studyMaterial.create({
          data: {
            ownerId: owner.id,
            subjectId: 'subject-computacion-nube',
            periodId: 'period-2026-2',
            title: 'Planilla Costos Cloud',
            visibility: 'PRIVATE',
            sources: {
              create: {
                sourceType: 'EXTERNAL_REFERENCE',
                reference: documentId,
                label: 'xlsx',
                metadata: {
                  purpose: 'study',
                  fileName: 'costos-cloud.xlsx',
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

        const v1 = await extractionService.extractMaterialXlsx({
          materialId: material.id,
          ownerId: owner.id,
          content: buildTestXlsx({
            coreTitle: 'Costos Cloud 2026',
            sharedStrings: ['Servicio', 'Costo', 'Total', 'Compute'],
            sheets: [
              {
                name: 'Costos',
                dimension: 'A1:C2',
                sheetDataXml: [
                  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>',
                  '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>40</v></c><c r="C2"><f>B2*2</f><v>80</v></c></row>',
                ].join(''),
              },
              {
                name: 'Vacia',
                sheetDataXml: '',
              },
            ],
          }),
        });

        expect(v1.status).toBe('extracted');
        expect(v1.versionNumber).toBe(1);
        expect(v1.versionStatus).toBe('READY');
        expect(v1.operationStatus).toBe('SUCCEEDED');
        expect(v1.subjectId).toBe('subject-computacion-nube');
        expect(v1.periodId).toBe('period-2026-2');
        expect(v1.emptySheets).toEqual(['Vacia']);
        expect(v1.blocks).toHaveLength(3);

        const v2Macro = await extractionService.extractMaterialXlsx({
          materialId: material.id,
          ownerId: owner.id,
          content: buildTestXlsx({
            sheets: [
              {
                name: 'Costos',
                sheetDataXml: '<row r="1"><c r="A1"><v>1</v></c></row>',
              },
            ],
            extraEntries: [
              { name: 'xl/vbaProject.bin', content: Buffer.from('VBA') },
            ],
          }),
        });

        expect(v2Macro.status).toBe('failed');
        expect(v2Macro.versionNumber).toBe(2);
        expect(v2Macro.versionStatus).toBe('FAILED');
        expect(v2Macro.error?.code).toBe('XLSX_MACROS_NOT_ALLOWED');

        const v3Corrupt = await extractionService.extractMaterialXlsx({
          materialId: material.id,
          ownerId: owner.id,
          content: Buffer.from('invalid-xlsx-bytes'),
        });

        expect(v3Corrupt.status).toBe('failed');
        expect(v3Corrupt.versionNumber).toBe(3);
        expect(v3Corrupt.error?.code).toBe('XLSX_CORRUPT');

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

        expect(persisted?.subjectId).toBe('subject-computacion-nube');
        expect(persisted?.periodId).toBe('period-2026-2');
        expect(persisted?.versions).toHaveLength(3);
        expect(persisted?.versions[0]?.status).toBe('READY');
        expect(persisted?.versions[0]?.blocks).toHaveLength(3);
        expect(persisted?.versions[0]?.blocks[2]?.blockType).toBe('FORMULA');
        expect(persisted?.versions[0]?.blocks[2]?.sourceLocator).toMatchObject({
          format: 'xlsx',
          sheetName: 'Costos',
          cell: 'C2',
          sheetRange: 'Costos!C2',
          formulaPolicy: 'stored_value_no_recalculation',
          hasCachedValue: true,
          recalculated: false,
          materialId: material.id,
          versionNumber: 1,
          subjectId: 'subject-computacion-nube',
          periodId: 'period-2026-2',
          documentId,
        });
        expect(persisted?.versions[1]?.status).toBe('FAILED');
        expect(persisted?.versions[1]?.blocks).toHaveLength(0);
        expect(persisted?.versions[2]?.status).toBe('FAILED');
        expect(persisted?.versions[2]?.blocks).toHaveLength(0);
        expect(persisted?.operations).toHaveLength(3);
        expect(persisted?.operations[0]?.status).toBe('SUCCEEDED');
        expect(persisted?.operations[1]?.errorCode).toBe(
          'XLSX_MACROS_NOT_ALLOWED',
        );
        expect(persisted?.operations[2]?.errorCode).toBe('XLSX_CORRUPT');
      } finally {
        await moduleFixture.close();
      }
    },
    15_000,
  );
});
