import { deflateRawSync } from 'node:zlib';
import { extractXlsxContent } from './xlsx-parser.js';
import { XLSX_FORMULA_POLICY } from './xlsx-extraction.types.js';

interface ZipEntrySpec {
  name: string;
  content: string | Buffer;
  compress?: boolean;
  flags?: number;
  corruptCrc?: boolean;
}

function buildCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
}

const CRC32_TABLE = buildCrc32Table();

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
    const useDeflate = entry.compress ?? false;
    const dataBuf = useDeflate ? deflateRawSync(rawBuf) : rawBuf;
    const method = useDeflate ? 8 : 0;
    const flags = entry.flags ?? 0;
    const checksum = entry.corruptCrc ? (crc32(rawBuf) ^ 0x12345678) >>> 0 : crc32(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(flags, 6);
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
    centralHeader.writeUInt16LE(flags, 8);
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

interface SyntheticSheetSpec {
  name: string;
  sheetDataXml: string;
  dimension?: string;
  state?: 'visible' | 'hidden' | 'veryHidden';
  compress?: boolean;
}

interface SyntheticWorkbookSpec {
  sheets: SyntheticSheetSpec[];
  sharedStrings?: string[];
  sharedStringsRawXml?: string;
  stylesXml?: string;
  coreTitle?: string;
  date1904?: boolean;
  contentTypesOverride?: string;
  extraWorkbookRelsXml?: string;
  extraEntries?: ZipEntrySpec[];
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildSyntheticXlsx(spec: SyntheticWorkbookSpec): Buffer {
  const sheetEntries: ZipEntrySpec[] = [];
  const sheetNodes: string[] = [];
  const relNodes: string[] = [];
  const contentTypeOverrides: string[] = [
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
  ];

  spec.sheets.forEach((sheet, idx) => {
    const num = idx + 1;
    const relId = `rId${num}`;
    const stateAttr = sheet.state ? ` state="${sheet.state}"` : '';
    sheetNodes.push(
      `<sheet name="${escapeXml(sheet.name)}" sheetId="${num}" r:id="${relId}"${stateAttr}/>`,
    );
    relNodes.push(
      `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${num}.xml"/>`,
    );
    contentTypeOverrides.push(
      `<Override PartName="/xl/worksheets/sheet${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    );
    const dimXml = sheet.dimension
      ? `<dimension ref="${escapeXml(sheet.dimension)}"/>`
      : '';
    sheetEntries.push({
      name: `xl/worksheets/sheet${num}.xml`,
      compress: sheet.compress ?? true,
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${dimXml}<sheetData>${sheet.sheetDataXml}</sheetData></worksheet>`,
    });
  });

  const entries: ZipEntrySpec[] = [];

  if (spec.sharedStrings || spec.sharedStringsRawXml) {
    const sstId = `rId${spec.sheets.length + 1}`;
    relNodes.push(
      `<Relationship Id="${sstId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`,
    );
    contentTypeOverrides.push(
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>',
    );
    const sstXml =
      spec.sharedStringsRawXml ??
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${spec.sharedStrings!.length}" uniqueCount="${spec.sharedStrings!.length}">${spec.sharedStrings!.map((s) => `<si><t>${escapeXml(s)}</t></si>`).join('')}</sst>`;
    entries.push({
      name: 'xl/sharedStrings.xml',
      compress: true,
      content: sstXml,
    });
  }

  if (spec.stylesXml) {
    const stylesId = `rId${spec.sheets.length + 2}`;
    relNodes.push(
      `<Relationship Id="${stylesId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    );
    contentTypeOverrides.push(
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    );
    entries.push({
      name: 'xl/styles.xml',
      compress: true,
      content: spec.stylesXml,
    });
  }

  if (spec.coreTitle) {
    entries.push({
      name: 'docProps/core.xml',
      compress: true,
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(spec.coreTitle)}</dc:title></cp:coreProperties>`,
    });
  }

  const contentTypesXml =
    spec.contentTypesOverride ??
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${contentTypeOverrides.join('')}</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbookPrXml = spec.date1904 ? '<workbookPr date1904="1"/>' : '';
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${workbookPrXml}<sheets>${sheetNodes.join('')}</sheets></workbook>`;
  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relNodes.join('')}${spec.extraWorkbookRelsXml ?? ''}</Relationships>`;

  entries.push(
    { name: '[Content_Types].xml', content: contentTypesXml, compress: true },
    { name: '_rels/.rels', content: rootRelsXml, compress: false },
    { name: 'xl/workbook.xml', content: workbookXml, compress: true },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: workbookRelsXml,
      compress: true,
    },
    ...sheetEntries,
    ...(spec.extraEntries ?? []),
  );

  return buildZipBuffer(entries);
}

describe('xlsx-parser (SN-08)', () => {
  it('extracts multi-sheet workbooks preserving sheet names, rows, cells, ranges, dates, rich text, and subject/period traceability', () => {
    const workbook = buildSyntheticXlsx({
      coreTitle: 'Planilla Calculo I',
      sharedStringsRawXml: `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4"><si><t>Estudiante</t></si><si><t>Parcial 1</t></si><si><r><t>Ana </t></r><r><t>Perez</t></r><rPh sb="0" eb="3"><t>ignored</t></rPh></si><si><t>Fecha</t></si></sst>`,
      stylesXml: `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
      sheets: [
        {
          name: 'Notas Parciales',
          dimension: 'A1:C3',
          sheetDataXml: [
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>3</v></c></row>',
            '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>18.5</v></c><c r="C2" s="1"><v>46023</v></c></row>',
          ].join(''),
        },
        {
          name: 'Resumen',
          dimension: 'A1:B2',
          compress: false,
          sheetDataXml: [
            '<row r="1"><c r="A1" t="inlineStr"><is><t>Aprobado</t></is></c><c r="B1" t="b"><v>1</v></c></row>',
          ].join(''),
        },
      ],
    });

    const result = extractXlsxContent(workbook, {
      documentId: 'doc-xlsx-01',
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
    });

    expect(result.status).toBe('extracted');
    expect(result.title).toBe('Planilla Calculo I');
    expect(result.formulaPolicy).toBe(XLSX_FORMULA_POLICY);
    expect(result.sheetCount).toBe(2);
    expect(result.emptySheets).toEqual([]);
    expect(result.totalRows).toBe(3);
    expect(result.totalCells).toBe(8);
    expect(result.totalFormulas).toBe(0);
    expect(result.requiresReview).toBe(false);
    expect(result.warnings).toEqual([]);
    expect(result.error).toBeNull();

    expect(result.sheets[0]).toMatchObject({
      sheetName: 'Notas Parciales',
      sheetIndex: 1,
      hasContent: true,
      declaredDimension: 'A1:C3',
      usedRange: 'A1:C2',
      rowCount: 2,
      cellCount: 6,
      warning: null,
    });

    expect(result.blocks).toHaveLength(3);
    expect(result.blocks[1]).toMatchObject({
      ordinal: 1,
      blockType: 'TABLE',
      kind: 'table_row',
      text: 'A2: Ana Perez | B2: 18.5 | C2: 2026-01-01',
      sheetName: 'Notas Parciales',
      sheetIndex: 1,
      row: 2,
      range: 'A2:C2',
      sourceLocator: {
        format: 'xlsx',
        sheetName: 'Notas Parciales',
        sheetIndex: 1,
        sheetCount: 2,
        row: 2,
        rowStart: 2,
        rowEnd: 2,
        columnStart: 'A',
        columnEnd: 'C',
        cell: null,
        cells: ['A2', 'B2', 'C2'],
        range: 'A2:C2',
        sheetRange: "'Notas Parciales'!A2:C2",
        localizer: "sheet:'Notas Parciales'!A2:C2",
        locator: 'sheet "Notas Parciales", row 2, range A2:C2',
        kind: 'table_row',
        documentId: 'doc-xlsx-01',
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
      },
    });

    expect(result.blocks[2]).toMatchObject({
      ordinal: 2,
      blockType: 'TABLE',
      text: 'A1: Aprobado | B1: TRUE',
      sourceLocator: {
        sheetName: 'Resumen',
        sheetIndex: 2,
        sheetRange: 'Resumen!A1:B1',
        localizer: 'sheet:Resumen!A1:B1',
      },
    });
  });

  it('never invents text for empty cells, empty rows, or empty sheets, and flags completely empty workbooks', () => {
    const sparseWorkbook = buildSyntheticXlsx({
      sharedStrings: ['Tema', '   ', 'Derivadas'],
      sheets: [
        {
          name: 'Temario',
          dimension: 'A1:E5',
          sheetDataXml: [
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"/><c r="C1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>   </t></is></c><c r="E1" t="s"><v>2</v></c></row>',
            '<row r="2"/>',
            '<row r="3"><c r="A3"/><c r="B3" t="s"><v>1</v></c></row>',
            '<row r="5"><c r="D5"><v>42</v></c></row>',
          ].join(''),
        },
        {
          name: 'HojaVacia',
          dimension: 'A1',
          sheetDataXml: '<row r="1"><c r="A1"/></row>',
        },
      ],
    });

    const sparse = extractXlsxContent(sparseWorkbook, {
      documentId: 'doc-sparse',
    });

    expect(sparse.status).toBe('extracted');
    expect(sparse.emptySheets).toEqual(['HojaVacia']);
    expect(sparse.requiresReview).toBe(true);
    expect(sparse.warnings).toEqual([
      expect.objectContaining({
        code: 'XLSX_EMPTY_SHEETS',
        sheets: ['HojaVacia'],
      }),
    ]);
    expect(sparse.sheets[0]?.usedRange).toBe('A1:E5');
    expect(sparse.sheets[0]?.rowCount).toBe(2);
    expect(sparse.sheets[0]?.cellCount).toBe(3);
    expect(sparse.sheets[1]).toMatchObject({
      sheetName: 'HojaVacia',
      hasContent: false,
      usedRange: null,
      rowCount: 0,
      cellCount: 0,
      blocks: [],
      warning: 'SHEET_EMPTY',
    });

    // Empty cells B1, C1, D1 and empty rows 2, 3 are omitted without inventing placeholders.
    expect(sparse.blocks).toHaveLength(2);
    expect(sparse.blocks[0]?.text).toBe('A1: Tema | E1: Derivadas');
    expect(sparse.blocks[0]?.sourceLocator.cells).toEqual(['A1', 'E1']);
    expect(sparse.blocks[1]?.text).toBe('D5: 42');
    expect(sparse.blocks[1]?.sourceLocator).toMatchObject({
      cell: 'D5',
      cells: ['D5'],
      range: 'D5',
      sheetRange: 'Temario!D5',
    });

    const completelyEmpty = buildSyntheticXlsx({
      sheets: [
        { name: 'Vacia1', sheetDataXml: '' },
        { name: 'Vacia2', sheetDataXml: '<row r="1"><c r="A1"/></row>' },
      ],
    });

    const emptyResult = extractXlsxContent(completelyEmpty);
    expect(emptyResult.status).toBe('insufficient_content');
    expect(emptyResult.requiresReview).toBe(true);
    expect(emptyResult.blocks).toEqual([]);
    expect(emptyResult.emptySheets).toEqual(['Vacia1', 'Vacia2']);
    expect(emptyResult.error).toMatchObject({ code: 'XLSX_NO_CONTENT' });
  });

  it('applies stored_value_no_recalculation policy for formulas: preserves stored values without recalculating and never invents missing cached values', () => {
    const formulaWorkbook = buildSyntheticXlsx({
      sharedStrings: ['Suma', 'SinCache', 'ErrorDiv', 'Peligrosa'],
      sheets: [
        {
          name: 'Formulas',
          sheetDataXml: [
            // Row 1: intentionally stale cached value 999 for =2+2 proves zero recalculation
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><f>2+2</f><v>999</v></c></row>',
            // Row 2: formula without <v> must NOT be computed (no invented 10)
            '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><f>5+5</f></c></row>',
            // Row 3: shared formula master + child without recalculation
            '<row r="3"><c r="A3"><f t="shared" ref="A3:B3" si="0">SUM(C1:C2)</f><v>30</v></c><c r="B3"><f t="shared" si="0"/><v>45</v></c></row>',
            // Row 4: stored error literal
            '<row r="4"><c r="A4" t="s"><v>2</v></c><c r="B4" t="e"><f>10/0</f><v>#DIV/0!</v></c></row>',
            // Row 5: potentially unsafe external/DDE formula kept strictly inert
            '<row r="5"><c r="A5" t="s"><v>3</v></c><c r="B5" t="str"><f>WEBSERVICE("https://example.invalid/data")</f><v>cached-text</v></c><c r="C5"><f>CMD|\' /C calc\'!A0</f></c></row>',
          ].join(''),
        },
      ],
    });

    const result = extractXlsxContent(formulaWorkbook, {
      documentId: 'doc-formulas',
    });

    expect(result.status).toBe('extracted');
    expect(result.formulaPolicy).toBe('stored_value_no_recalculation');
    expect(result.totalFormulas).toBe(7);
    expect(result.requiresReview).toBe(true);

    // Row 1 stored cached value preserved without recalculation
    const row1 = result.sheets[0]?.rows[0];
    expect(row1?.cells[1]).toMatchObject({
      address: 'B1',
      dataType: 'formula',
      formula: '=2+2',
      value: '999',
      cachedValue: '999',
      hasCachedValue: true,
      recalculated: false,
      flaggedFormula: false,
    });

    // Row 2 missing cached value is NOT recalculated or invented
    const row2 = result.sheets[0]?.rows[1];
    expect(row2?.cells[1]).toMatchObject({
      address: 'B2',
      dataType: 'formula',
      formula: '=5+5',
      value: null,
      cachedValue: null,
      hasCachedValue: false,
      recalculated: false,
    });

    const row2TableBlock = result.blocks.find(
      (b) => b.blockType === 'TABLE' && b.row === 2,
    );
    expect(row2TableBlock?.text).toBe('A2: SinCache');
    expect(row2TableBlock?.sourceLocator.cells).toEqual(['A2']);

    const row2FormulaBlock = result.blocks.find(
      (b) => b.blockType === 'FORMULA' && b.sourceLocator.cell === 'B2',
    );
    expect(row2FormulaBlock?.text).toBe('=5+5 [stored_value: unavailable]');
    expect(row2FormulaBlock?.sourceLocator).toMatchObject({
      formulaPolicy: 'stored_value_no_recalculation',
      hasCachedValue: false,
      recalculated: false,
      cell: 'B2',
      sheetRange: 'Formulas!B2',
    });

    // Row 1 formula block preserves stored value
    const row1FormulaBlock = result.blocks.find(
      (b) => b.blockType === 'FORMULA' && b.sourceLocator.cell === 'B1',
    );
    expect(row1FormulaBlock?.text).toBe('=2+2 [stored_value: 999]');
    expect(row1FormulaBlock?.sourceLocator.hasCachedValue).toBe(true);

    // Shared formula child preserved without recalculation
    const row3ChildFormulaBlock = result.blocks.find(
      (b) => b.blockType === 'FORMULA' && b.sourceLocator.cell === 'B3',
    );
    expect(row3ChildFormulaBlock?.text).toBe('=SUM(C1:C2) [stored_value: 45]');

    // Warnings capture missing cached values, unsafe formulas, and error values
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'XLSX_FORMULA_WITHOUT_CACHED_VALUE',
          cells: ['Formulas!B2', 'Formulas!C5'],
        }),
        expect.objectContaining({
          code: 'XLSX_UNSAFE_FORMULA_FLAGGED',
          cells: ['Formulas!B5', 'Formulas!C5'],
        }),
        expect.objectContaining({
          code: 'XLSX_FORMULA_ERROR_VALUE',
          cells: ['Formulas!B4'],
        }),
      ]),
    );
  });

  it('rejects macro-enabled workbooks (vbaProject.bin, macro Content_Types, XLM macrosheets, declared hasMacros)', () => {
    const withVbaBin = buildSyntheticXlsx({
      sheets: [{ name: 'Sheet1', sheetDataXml: '<row r="1"><c r="A1"><v>1</v></c></row>' }],
      extraEntries: [
        { name: 'xl/vbaProject.bin', content: Buffer.from('FAKE-VBA-PAYLOAD') },
      ],
    });
    expect(extractXlsxContent(withVbaBin)).toMatchObject({
      status: 'failed',
      blocks: [],
      error: { code: 'XLSX_MACROS_NOT_ALLOWED' },
    });

    const withMacroContentType = buildSyntheticXlsx({
      sheets: [{ name: 'Sheet1', sheetDataXml: '<row r="1"><c r="A1"><v>1</v></c></row>' }],
      contentTypesOverride:
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/></Types>',
    });
    expect(extractXlsxContent(withMacroContentType)).toMatchObject({
      status: 'failed',
      error: { code: 'XLSX_MACROS_NOT_ALLOWED' },
    });

    const withMacroSheet = buildSyntheticXlsx({
      sheets: [{ name: 'Sheet1', sheetDataXml: '<row r="1"><c r="A1"><v>1</v></c></row>' }],
      extraEntries: [
        { name: 'xl/macrosheets/sheet1.xml', content: '<macrosheet/>' },
      ],
    });
    expect(extractXlsxContent(withMacroSheet)).toMatchObject({
      status: 'failed',
      error: { code: 'XLSX_MACROS_NOT_ALLOWED' },
    });

    const validWorkbook = buildSyntheticXlsx({
      sheets: [{ name: 'Sheet1', sheetDataXml: '<row r="1"><c r="A1"><v>1</v></c></row>' }],
    });
    expect(
      extractXlsxContent(validWorkbook, {
        declaredMetadata: { hasMacros: true },
      }),
    ).toMatchObject({
      status: 'failed',
      error: { code: 'XLSX_MACROS_NOT_ALLOWED' },
    });
  });

  it('explicitly rejects legacy .xls OLE2 binaries and encrypted OOXML workbooks', () => {
    const legacyXls = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.from('Workbook BIFF8 legacy content', 'utf8'),
    ]);
    expect(extractXlsxContent(legacyXls)).toMatchObject({
      status: 'failed',
      blocks: [],
      error: { code: 'XLSX_LEGACY_XLS_NOT_SUPPORTED' },
    });

    const encryptedOle2 = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.from('EncryptionInfo', 'utf16le'),
      Buffer.from('EncryptedPackage', 'utf16le'),
    ]);
    expect(extractXlsxContent(encryptedOle2)).toMatchObject({
      status: 'failed',
      blocks: [],
      error: { code: 'XLSX_ENCRYPTED' },
    });

    const encryptedZip = buildZipBuffer([
      { name: '[Content_Types].xml', content: '<Types/>', flags: 0x0001 },
    ]);
    expect(extractXlsxContent(encryptedZip)).toMatchObject({
      status: 'failed',
      error: { code: 'XLSX_ENCRYPTED' },
    });
  });

  it('rejects corrupt, truncated, bad-CRC, XXE, traversal, oversized, and sheet-limit-exceeded workbooks', () => {
    expect(extractXlsxContent(Buffer.alloc(0))).toMatchObject({
      status: 'failed',
      error: { code: 'XLSX_CORRUPT' },
    });

    expect(extractXlsxContent(Buffer.from('not a zip file'))).toMatchObject({
      status: 'failed',
      error: { code: 'XLSX_CORRUPT' },
    });

    const badCrcZip = buildZipBuffer([
      {
        name: '[Content_Types].xml',
        content: '<Types/>',
        corruptCrc: true,
      },
    ]);
    expect(extractXlsxContent(badCrcZip)).toMatchObject({
      status: 'failed',
      error: { code: 'XLSX_CORRUPT' },
    });

    const missingWorkbookZip = buildZipBuffer([
      {
        name: '[Content_Types].xml',
        content:
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
      },
    ]);
    expect(extractXlsxContent(missingWorkbookZip)).toMatchObject({
      status: 'failed',
      error: { code: 'XLSX_CORRUPT' },
    });

    const xxeWorkbook = buildSyntheticXlsx({
      sheets: [
        {
          name: 'Sheet1',
          sheetDataXml:
            '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><row r="1"><c r="A1"><v>1</v></c></row>',
        },
      ],
    });
    expect(extractXlsxContent(xxeWorkbook)).toMatchObject({
      status: 'failed',
      error: { code: 'XLSX_CORRUPT' },
    });

    const traversalZip = buildZipBuffer([
      { name: '../outside.xml', content: '<x/>' },
    ]);
    expect(extractXlsxContent(traversalZip)).toMatchObject({
      status: 'failed',
      error: { code: 'XLSX_CORRUPT' },
    });

    const manySheets = buildSyntheticXlsx({
      sheets: [
        { name: 'S1', sheetDataXml: '<row r="1"><c r="A1"><v>1</v></c></row>' },
        { name: 'S2', sheetDataXml: '<row r="1"><c r="A1"><v>2</v></c></row>' },
        { name: 'S3', sheetDataXml: '<row r="1"><c r="A1"><v>3</v></c></row>' },
      ],
    });
    expect(extractXlsxContent(manySheets, { maxSheets: 2 })).toMatchObject({
      status: 'failed',
      error: { code: 'XLSX_SHEET_LIMIT_EXCEEDED' },
    });

    expect(
      extractXlsxContent(manySheets, { maxUncompressedBytes: 128 }),
    ).toMatchObject({
      status: 'failed',
      error: { code: 'XLSX_CORRUPT' },
    });
  });
});
