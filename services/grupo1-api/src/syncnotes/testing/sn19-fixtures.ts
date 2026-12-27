import { deflateRawSync, deflateSync } from 'node:zlib';
import type { ImportMaterialDto } from '../presentation/dto/import-material.dto.js';
import {
  DEFAULT_MAX_FILE_SIZE_BYTES,
  DEFAULT_MIN_FILE_SIZE_BYTES,
  PDF_MEDIA_TYPE,
  XLSX_MEDIA_TYPE,
} from '../domain/import-validation.js';
import type { PdfDocumentReader } from '../domain/pdf-extraction.types.js';
import type { XlsxDocumentReader } from '../domain/xlsx-extraction.types.js';

export const SN19_OWNER_A = {
  externalId: 'sn19-student-a',
  displayName: 'Ana SN19',
} as const;

export const SN19_OWNER_B = {
  externalId: 'sn19-student-b',
  displayName: 'Beto SN19',
} as const;

export const SN19_SUBJECT_ID = 'subject-sn19-calculo';
export const SN19_PERIOD_ID = 'period-2026-2';

export interface Sn19BinaryFixture {
  documentId: string;
  fileName: string;
  mediaType: string;
  extension: string;
  buffer: Buffer;
  dto: ImportMaterialDto;
}

export interface Sn19FixturesBundle {
  pdf: Sn19BinaryFixture;
  xlsx: Sn19BinaryFixture;
}

function escapePdfLiteral(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

interface SyntheticPdfPage {
  contentStream: string;
  compress?: boolean;
}

function buildSyntheticPdfBuffer(options: {
  title: string;
  pages: SyntheticPdfPage[];
}): Buffer {
  const objects: Array<{ id: number; body: Buffer }> = [];
  let nextId = 1;
  const alloc = () => nextId++;

  const catalogId = alloc();
  const pagesId = alloc();
  const regularFontId = alloc();
  const boldFontId = alloc();
  const infoId = alloc();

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

  for (const page of options.pages) {
    const pageId = alloc();
    pageIds.push(pageId);

    const contentId = alloc();
    const rawStream = Buffer.from(page.contentStream, 'latin1');
    const streamBytes = page.compress ? deflateSync(rawStream) : rawStream;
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

    objects.push({
      id: pageId,
      body: Buffer.from(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${regularFontId} 0 R /F2 ${boldFontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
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
    body: Buffer.from(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`, 'latin1'),
  });
  objects.push({
    id: infoId,
    body: Buffer.from(
      `<< /Title (${escapePdfLiteral(options.title)}) >>`,
      'latin1',
    ),
  });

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
    const off = offsets[id] ?? 0;
    xrefLines.push(`${String(off).padStart(10, '0')} 00000 n `);
  }
  const trailer = `${xrefLines.join('\n')}\ntrailer\n<< /Size ${nextId} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(trailer, 'latin1'));

  return Buffer.concat(chunks);
}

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
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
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
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function buildSyntheticXlsxBuffer(options: {
  coreTitle: string;
  sharedStrings: string[];
  sheets: Array<{
    name: string;
    dimension: string;
    sheetDataXml: string;
  }>;
}): Buffer {
  const sheetEntries: ZipEntrySpec[] = [];
  const sheetNodes: string[] = [];
  const relNodes: string[] = [];
  const contentTypeOverrides: string[] = [
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
  ];

  options.sheets.forEach((sheet, idx) => {
    const num = idx + 1;
    const relId = `rId${num}`;
    sheetNodes.push(
      `<sheet name="${escapeXml(sheet.name)}" sheetId="${num}" r:id="${relId}"/>`,
    );
    relNodes.push(
      `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${num}.xml"/>`,
    );
    contentTypeOverrides.push(
      `<Override PartName="/xl/worksheets/sheet${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    );
    sheetEntries.push({
      name: `xl/worksheets/sheet${num}.xml`,
      compress: true,
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="${escapeXml(sheet.dimension)}"/><sheetData>${sheet.sheetDataXml}</sheetData></worksheet>`,
    });
  });

  const sstRelId = `rId${options.sheets.length + 1}`;
  relNodes.push(
    `<Relationship Id="${sstRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`,
  );
  contentTypeOverrides.push(
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>',
  );

  const sstXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${options.sharedStrings.length}" uniqueCount="${options.sharedStrings.length}">${options.sharedStrings.map((s) => `<si><t>${escapeXml(s)}</t></si>`).join('')}</sst>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${contentTypeOverrides.join('')}</Types>`;
  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetNodes.join('')}</sheets></workbook>`;
  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relNodes.join('')}</Relationships>`;
  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(options.coreTitle)}</dc:title></cp:coreProperties>`;

  return buildZipBuffer([
    { name: '[Content_Types].xml', content: contentTypesXml, compress: true },
    { name: '_rels/.rels', content: rootRelsXml, compress: false },
    { name: 'xl/workbook.xml', content: workbookXml, compress: true },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: workbookRelsXml,
      compress: true,
    },
    { name: 'xl/sharedStrings.xml', content: sstXml, compress: true },
    { name: 'docProps/core.xml', content: coreXml, compress: true },
    ...sheetEntries,
  ]);
}

export function buildSn19PdfFixture(
  ownerId: string,
  options?: {
    documentId?: string;
    title?: string;
  },
): Sn19BinaryFixture {
  const documentId = options?.documentId ?? 'sn19-doc-pdf-001';
  const fileName = 'sn19-calculo-apuntes.pdf';
  const title = options?.title ?? 'SN19 Apuntes de Calculo';

  const contentLines = buildSyntheticPdfBuffer({
    title,
    pages: [
      {
        compress: false,
        contentStream: [
          'BT',
          '/F2 18 Tf',
          '72 720 Td',
          '(Teorema Fundamental del Calculo) Tj',
          '/F1 12 Tf',
          '0 -28 Td',
          '(El teorema fundamental del calculo relaciona directamente la derivacion y la integracion continua.) Tj',
          '0 -16 Td',
          '(Cuando una funcion f es continua en un intervalo cerrado a b, su funcion integral resulta derivable.) Tj',
          '0 -16 Td',
          '(Este resultado permite evaluar integrales definidas mediante una antiderivada sin recurrir a sumas de Riemann.) Tj',
          '0 -16 Td',
          '(La primera parte garantiza la existencia de primitivas y la segunda establece la regla de Barrow.) Tj',
          'ET',
        ].join('\n'),
      },
      {
        compress: true,
        contentStream: [
          'BT',
          '/F2 16 Tf',
          '72 720 Td',
          '(Integracion por Partes) Tj',
          '/F1 12 Tf',
          '0 -26 Td',
          '(La integracion por partes transforma el producto de funciones en una integral mas simple.) Tj',
          '0 -16 Td',
          '(Se obtiene a partir de la regla de derivacion del producto y resulta util para polinomios y exponenciales.) Tj',
          '0 -16 Td',
          '(La eleccion adecuada de u y dv reduce progresivamente la complejidad algebraica del integrando.) Tj',
          'ET',
        ].join('\n'),
      },
    ],
  });
  const buffer = contentLines;

  return {
    documentId,
    fileName,
    mediaType: PDF_MEDIA_TYPE,
    extension: '.pdf',
    buffer,
    dto: {
      documentId,
      ownerId,
      subjectId: SN19_SUBJECT_ID,
      periodId: SN19_PERIOD_ID,
      purpose: 'study',
      fileName,
      fileSize: buffer.length,
      mediaType: PDF_MEDIA_TYPE,
      extension: '.pdf',
      metadata: {
        title,
        pageCount: 2,
      },
    },
  };
}

export function buildSn19XlsxFixture(
  ownerId: string,
  options?: {
    documentId?: string;
    title?: string;
  },
): Sn19BinaryFixture {
  const documentId = options?.documentId ?? 'sn19-doc-xlsx-001';
  const fileName = 'sn19-calculo-planilla.xlsx';
  const title = options?.title ?? 'SN19 Planilla de Calculo';

  const buffer = buildSyntheticXlsxBuffer({
    coreTitle: title,
    sharedStrings: [
      'Estudiante',
      'Parcial 1',
      'Promedio Ponderado',
      'Lucia Mendoza',
      'Carlos Rivera',
      'Tema',
      'Guia',
      'Observaciones',
      'Limites laterales',
      'Guia 04',
      'Derivadas implicitas',
      'Guia 05',
      'Placeholder vacio',
    ],
    sheets: [
      {
        name: 'Notas',
        dimension: 'A1:C4',
        sheetDataXml: [
          // Row 1: Headers
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>',
          // Row 2: Data + formula with cached value (no recalculation)
          '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>18</v></c><c r="C2"><f>AVERAGE(B2:B2)</f><v>18</v></c></row>',
          // Row 3: Second student row
          '<row r="3"><c r="A3" t="s"><v>4</v></c><c r="B3"><v>16</v></c><c r="C3"><f>AVERAGE(B3:B3)</f><v>16</v></c></row>',
          // Row 4: Empty cells (must not invent content)
          '<row r="4"><c r="A4"/><c r="B4"/></row>',
        ].join(''),
      },
      {
        name: 'Ejercicios',
        dimension: 'A1:C3',
        sheetDataXml: [
          '<row r="1"><c r="A1" t="s"><v>5</v></c><c r="B1" t="s"><v>6</v></c><c r="C1" t="s"><v>7</v></c></row>',
          '<row r="2"><c r="A2" t="s"><v>8</v></c><c r="B2" t="s"><v>9</v></c><c r="C2"/></row>',
          '<row r="3"><c r="A3" t="s"><v>10</v></c><c r="B3" t="s"><v>11</v></c><c r="C3"/></row>',
        ].join(''),
      },
    ],
  });

  return {
    documentId,
    fileName,
    mediaType: XLSX_MEDIA_TYPE,
    extension: '.xlsx',
    buffer,
    dto: {
      documentId,
      ownerId,
      subjectId: SN19_SUBJECT_ID,
      periodId: SN19_PERIOD_ID,
      purpose: 'course_material',
      fileName,
      fileSize: buffer.length,
      mediaType: XLSX_MEDIA_TYPE,
      extension: '.xlsx',
      metadata: {
        title,
        sheetCount: 2,
        sheetNames: ['Notas', 'Ejercicios'],
      },
    },
  };
}

export interface Sn19NegativeCase {
  name: string;
  expectedStatus: number;
  expectedCode: string;
  payload: Record<string, unknown>;
}

export function buildSn19NegativePayloads(ownerId: string): Sn19NegativeCase[] {
  return [
    {
      name: 'legacy .xls workbook (not certified)',
      expectedStatus: 415,
      expectedCode: 'UNSUPPORTED_FORMAT',
      payload: {
        documentId: 'sn19-neg-xls-001',
        ownerId,
        subjectId: SN19_SUBJECT_ID,
        periodId: SN19_PERIOD_ID,
        purpose: 'study',
        fileName: 'planilla-legada.xls',
        fileSize: 4096,
        mediaType: 'application/vnd.ms-excel',
        extension: '.xls',
      },
    },
    {
      name: 'file larger than configured maximum limit',
      expectedStatus: 413,
      expectedCode: 'FILE_TOO_LARGE',
      payload: {
        documentId: 'sn19-neg-too-large-001',
        ownerId,
        subjectId: SN19_SUBJECT_ID,
        periodId: SN19_PERIOD_ID,
        purpose: 'study',
        fileName: 'apuntes-enormes.pdf',
        fileSize: DEFAULT_MAX_FILE_SIZE_BYTES + 1,
        mediaType: PDF_MEDIA_TYPE,
        extension: '.pdf',
      },
    },
    {
      name: 'file smaller than configured minimum limit',
      expectedStatus: 422,
      expectedCode: 'FILE_TOO_SMALL',
      payload: {
        documentId: 'sn19-neg-too-small-001',
        ownerId,
        subjectId: SN19_SUBJECT_ID,
        periodId: SN19_PERIOD_ID,
        purpose: 'study',
        fileName: 'apuntes-vacios.pdf',
        fileSize: Math.max(1, DEFAULT_MIN_FILE_SIZE_BYTES - 1),
        mediaType: PDF_MEDIA_TYPE,
        extension: '.pdf',
      },
    },
    {
      name: 'corrupted document metadata',
      expectedStatus: 422,
      expectedCode: 'CORRUPTED_DOCUMENT',
      payload: {
        documentId: 'sn19-neg-corrupt-001',
        ownerId,
        subjectId: SN19_SUBJECT_ID,
        periodId: SN19_PERIOD_ID,
        purpose: 'study',
        fileName: 'apuntes-corruptos.pdf',
        fileSize: 4096,
        mediaType: PDF_MEDIA_TYPE,
        extension: '.pdf',
        metadata: { corrupted: true },
      },
    },
    {
      name: 'password-protected / encrypted document',
      expectedStatus: 422,
      expectedCode: 'DOCUMENT_PROTECTED',
      payload: {
        documentId: 'sn19-neg-encrypted-001',
        ownerId,
        subjectId: SN19_SUBJECT_ID,
        periodId: SN19_PERIOD_ID,
        purpose: 'study',
        fileName: 'apuntes-protegidos.pdf',
        fileSize: 4096,
        mediaType: PDF_MEDIA_TYPE,
        extension: '.pdf',
        metadata: { encrypted: true },
      },
    },
    {
      name: 'workbook containing macros (flagged metadata)',
      expectedStatus: 422,
      expectedCode: 'MACROS_NOT_ALLOWED',
      payload: {
        documentId: 'sn19-neg-macros-001',
        ownerId,
        subjectId: SN19_SUBJECT_ID,
        periodId: SN19_PERIOD_ID,
        purpose: 'course_material',
        fileName: 'planilla-macros.xlsx',
        fileSize: 4096,
        mediaType: XLSX_MEDIA_TYPE,
        extension: '.xlsx',
        metadata: { hasMacros: true },
      },
    },
    {
      name: 'macro-enabled .xlsm extension',
      expectedStatus: 415,
      expectedCode: 'UNSUPPORTED_FORMAT',
      payload: {
        documentId: 'sn19-neg-xlsm-001',
        ownerId,
        subjectId: SN19_SUBJECT_ID,
        periodId: SN19_PERIOD_ID,
        purpose: 'course_material',
        fileName: 'planilla-macros.xlsm',
        fileSize: 4096,
        mediaType: 'application/vnd.ms-excel.sheet.macroEnabled.12',
        extension: '.xlsm',
      },
    },
    {
      name: 'arbitrary URL passed as documentId',
      expectedStatus: 422,
      expectedCode: 'INVALID_DOCUMENT_REFERENCE',
      payload: {
        documentId: 'https://evil.example/apuntes.pdf',
        ownerId,
        subjectId: SN19_SUBJECT_ID,
        periodId: SN19_PERIOD_ID,
        purpose: 'study',
        fileName: 'apuntes.pdf',
        fileSize: 4096,
        mediaType: PDF_MEDIA_TYPE,
        extension: '.pdf',
      },
    },
  ];
}

export function createSn19DocumentReaders(params: {
  authorizedOwnerId: string;
  fixtures: Sn19FixturesBundle;
}): {
  pdfReader: PdfDocumentReader;
  xlsxReader: XlsxDocumentReader;
} {
  const { authorizedOwnerId, fixtures } = params;
  const pdfMap = new Map<string, Buffer>([
    [fixtures.pdf.documentId, fixtures.pdf.buffer],
  ]);
  const xlsxMap = new Map<string, Buffer>([
    [fixtures.xlsx.documentId, fixtures.xlsx.buffer],
  ]);

  const pdfReader: PdfDocumentReader = {
    async readPdf(request) {
      if (request.ownerId !== authorizedOwnerId) {
        throw new Error('Unauthorized document access in platform storage');
      }
      const buffer = pdfMap.get(request.documentId);
      if (!buffer) {
        throw new Error(`PDF fixture not found: ${request.documentId}`);
      }
      return { content: buffer };
    },
  };

  const xlsxReader: XlsxDocumentReader = {
    async readXlsx(request) {
      if (request.ownerId !== authorizedOwnerId) {
        throw new Error('Unauthorized document access in platform storage');
      }
      const buffer = xlsxMap.get(request.documentId);
      if (!buffer) {
        throw new Error(`XLSX fixture not found: ${request.documentId}`);
      }
      return { content: buffer };
    },
  };

  return { pdfReader, xlsxReader };
}
