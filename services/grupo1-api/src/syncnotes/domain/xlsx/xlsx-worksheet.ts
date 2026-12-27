import {
  type ExtractedXlsxBlock,
  type ExtractedXlsxCell,
  type ExtractedXlsxRow,
  type ExtractedXlsxSheet,
  XLSX_FORMULA_POLICY,
  type XlsxSourceLocator,
} from '../xlsx-extraction.types.js';
import {
  extractCellFromXml,
  isSpreadsheetErrorLiteral,
} from './xlsx-cell.js';
import {
  InternalXlsxParseError,
  type StylesInfo,
  type WorkbookSheetDescriptor,
} from './xlsx-errors.js';
import {
  columnIndexToLetters,
  columnLettersToIndex,
  formatSheetRange,
} from './xlsx-limits.js';
import {
  XlsxBlockMeta,
  XlsxParserErrorCode,
  XlsxParserMessageBuilder,
  XlsxSheetWarning,
} from './xlsx-parser.constants.js';
import { parseXmlAttributes } from './xlsx-xml.js';

/** Parameters for parsing a single worksheet XML part. */
export interface ParseWorksheetParams {
  sheetXml: string;
  descriptor: WorkbookSheetDescriptor;
  sheetCount: number;
  sharedStrings: string[];
  styles: StylesInfo;
  is1904: boolean;
  documentId: string | null;
  subjectId?: string;
  periodId?: string;
  startingOrdinal: number;
}

/** Parsed worksheet output along with formula warnings and next block ordinal. */
export interface ParseWorksheetOutput {
  sheet: ExtractedXlsxSheet;
  nextOrdinal: number;
  formulasWithoutCachedValue: string[];
  flaggedFormulaCells: string[];
  formulaErrorCells: string[];
}

/** Parses a worksheet XML document into rows, blocks, and source locators. */
export function parseWorksheetXml(
  params: ParseWorksheetParams,
): ParseWorksheetOutput {
  const { sheetXml, descriptor } = params;

  if (
    !/<(?:[a-z0-9_]+:)?worksheet\b/i.test(sheetXml) ||
    !/<\/(?:[a-z0-9_]+:)?worksheet>/i.test(sheetXml)
  ) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserMessageBuilder.malformedWorksheetXml(descriptor.name),
    );
  }

  let declaredDimension: string | null = null;
  const dimMatch = /<(?:[a-z0-9_]+:)?dimension\b([^>]*?)\/?>/i.exec(sheetXml);
  if (dimMatch) {
    const attrs = parseXmlAttributes(dimMatch[1] ?? '');
    if (attrs.ref && attrs.ref.trim().length > 0) {
      declaredDimension = attrs.ref.trim();
    }
  }

  const sheetDataEmptyMatch = /<(?:[a-z0-9_]+:)?sheetData\b[^>]*\/>/i.exec(
    sheetXml,
  );
  const sheetDataBodyMatch =
    /<(?:[a-z0-9_]+:)?sheetData\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_]+:)?sheetData>/i.exec(
      sheetXml,
    );

  if (!sheetDataEmptyMatch && !sheetDataBodyMatch) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserMessageBuilder.missingSheetData(descriptor.name),
    );
  }

  const sheetDataXml = sheetDataBodyMatch?.[1] ?? '';
  const {
    rowsByNumber,
    formulasWithoutCachedValue,
    flaggedFormulaCells,
    formulaErrorCells,
  } = parseSheetDataRows(sheetDataXml, params);

  const built = buildSheetRowsAndBlocks(rowsByNumber, params);
  const hasContent = built.extractedRows.length > 0;
  let usedRange: string | null = null;
  if (hasContent) {
    const startAddr = `${columnIndexToLetters(built.minCol)}${built.minRow}`;
    const endAddr = `${columnIndexToLetters(built.maxCol)}${built.maxRow}`;
    usedRange = startAddr === endAddr ? startAddr : `${startAddr}:${endAddr}`;
  }

  return {
    sheet: {
      sheetName: descriptor.name,
      sheetIndex: descriptor.sheetIndex,
      sheetId: descriptor.sheetId,
      state: descriptor.state,
      hasContent,
      declaredDimension,
      usedRange,
      rowCount: built.extractedRows.length,
      cellCount: built.cellCount,
      formulaCount: built.formulaCount,
      rows: built.extractedRows,
      blocks: built.sheetBlocks,
      warning: hasContent ? null : XlsxSheetWarning.SHEET_EMPTY,
    },
    nextOrdinal: built.nextOrdinal,
    formulasWithoutCachedValue,
    flaggedFormulaCells,
    formulaErrorCells,
  };
}

function parseSheetDataRows(
  sheetDataXml: string,
  params: ParseWorksheetParams,
) {
  const { descriptor, sharedStrings, styles, is1904 } = params;
  const sharedFormulas = new Map<string, string>();
  const rowsByNumber = new Map<number, Map<number, ExtractedXlsxCell>>();

  const formulasWithoutCachedValue: string[] = [];
  const flaggedFormulaCells: string[] = [];
  const formulaErrorCells: string[] = [];

  const rowRegex =
    /<(?:[a-z0-9_]+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[a-z0-9_]+:)?row>)/gi;
  let lastRowNumber = 0;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(sheetDataXml)) !== null) {
    const rowAttrs = parseXmlAttributes(rowMatch[1] ?? '');
    const rowBody = rowMatch[2];
    const parsedRowAttr = rowAttrs.r ? Number(rowAttrs.r) : NaN;
    const rowNumber =
      Number.isInteger(parsedRowAttr) && parsedRowAttr > 0
        ? parsedRowAttr
        : lastRowNumber + 1;
    lastRowNumber = rowNumber;

    if (!rowBody) {
      continue;
    }

    const cellRegex =
      /<(?:[a-z0-9_]+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[a-z0-9_]+:)?c>)/gi;
    let lastColIndex = 0;
    let cellMatch: RegExpExecArray | null;

    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const cellAttrs = parseXmlAttributes(cellMatch[1] ?? '');
      const cellBody = cellMatch[2];

      let colIndex: number;
      let cellRowNumber = rowNumber;
      let columnLetters: string;
      let address: string;

      if (cellAttrs.r) {
        const refMatch = /^([A-Za-z]+)(\d+)$/.exec(cellAttrs.r.trim());
        if (!refMatch) {
          throw new InternalXlsxParseError(
            XlsxParserErrorCode.XLSX_CORRUPT,
            XlsxParserMessageBuilder.invalidCellAddress(
              cellAttrs.r,
              descriptor.name,
            ),
          );
        }
        columnLetters = refMatch[1]!.toUpperCase();
        colIndex = columnLettersToIndex(columnLetters);
        cellRowNumber = Number(refMatch[2]);
        address = `${columnLetters}${cellRowNumber}`;
      } else {
        colIndex = lastColIndex + 1;
        columnLetters = columnIndexToLetters(colIndex);
        address = `${columnLetters}${cellRowNumber}`;
      }
      lastColIndex = colIndex;

      if (!cellBody) {
        // Self-closing <c .../> represents an empty styled cell: skip without inventing content.
        continue;
      }

      const extractedCell = extractCellFromXml({
        cellBody,
        cellTypeAttr: cellAttrs.t,
        styleAttr: cellAttrs.s,
        address,
        row: cellRowNumber,
        column: columnLetters,
        columnIndex: colIndex,
        sheetName: descriptor.name,
        sharedStrings,
        styles,
        is1904,
        sharedFormulas,
      });

      if (!extractedCell) {
        continue;
      }

      let rowCellsMap = rowsByNumber.get(cellRowNumber);
      if (!rowCellsMap) {
        rowCellsMap = new Map<number, ExtractedXlsxCell>();
        rowsByNumber.set(cellRowNumber, rowCellsMap);
      }
      rowCellsMap.set(colIndex, extractedCell);

      const qualifiedAddress = formatSheetRange(descriptor.name, address);
      if (extractedCell.formula !== null) {
        if (!extractedCell.hasCachedValue) {
          formulasWithoutCachedValue.push(qualifiedAddress);
        }
        if (extractedCell.flaggedFormula) {
          flaggedFormulaCells.push(qualifiedAddress);
        }
        if (
          extractedCell.hasCachedValue &&
          extractedCell.cachedValue !== null &&
          isSpreadsheetErrorLiteral(extractedCell.cachedValue)
        ) {
          formulaErrorCells.push(qualifiedAddress);
        }
      }
    }
  }

  return {
    rowsByNumber,
    formulasWithoutCachedValue,
    flaggedFormulaCells,
    formulaErrorCells,
  };
}

function buildSheetRowsAndBlocks(
  rowsByNumber: Map<number, Map<number, ExtractedXlsxCell>>,
  params: ParseWorksheetParams,
) {
  const { descriptor, sheetCount, documentId, subjectId, periodId } = params;
  const sortedRowNumbers = [...rowsByNumber.keys()].sort((a, b) => a - b);
  const extractedRows: ExtractedXlsxRow[] = [];
  const sheetBlocks: ExtractedXlsxBlock[] = [];

  let minRow = Number.POSITIVE_INFINITY;
  let maxRow = 0;
  let minCol = Number.POSITIVE_INFINITY;
  let maxCol = 0;
  let cellCount = 0;
  let formulaCount = 0;
  let ordinal = params.startingOrdinal;

  for (const rowNumber of sortedRowNumbers) {
    const rowMap = rowsByNumber.get(rowNumber)!;
    const cells = [...rowMap.values()].sort(
      (a, b) => a.columnIndex - b.columnIndex,
    );
    if (cells.length === 0) {
      continue;
    }

    const firstCell = cells[0]!;
    const lastCell = cells[cells.length - 1]!;
    const rowRange =
      firstCell.address === lastCell.address
        ? firstCell.address
        : `${firstCell.address}:${lastCell.address}`;
    const rowSheetRange = formatSheetRange(descriptor.name, rowRange);

    extractedRows.push({
      rowNumber,
      range: rowRange,
      sheetRange: rowSheetRange,
      cells,
    });

    minRow = Math.min(minRow, rowNumber);
    maxRow = Math.max(maxRow, rowNumber);
    minCol = Math.min(minCol, firstCell.columnIndex);
    maxCol = Math.max(maxCol, lastCell.columnIndex);
    cellCount += cells.length;

    const valueCells = cells.filter((cell) => cell.value !== null);
    if (valueCells.length > 0) {
      sheetBlocks.push(
        buildTableRowBlock(valueCells, {
          descriptor,
          sheetCount,
          rowNumber,
          ordinal,
          documentId,
          subjectId,
          periodId,
        }),
      );
      ordinal += 1;
    }

    for (const cell of cells) {
      if (cell.formula === null) {
        continue;
      }
      formulaCount += 1;
      sheetBlocks.push(
        buildFormulaBlock(cell, {
          descriptor,
          sheetCount,
          ordinal,
          documentId,
          subjectId,
          periodId,
        }),
      );
      ordinal += 1;
    }
  }

  return {
    extractedRows,
    sheetBlocks,
    minRow,
    maxRow,
    minCol,
    maxCol,
    cellCount,
    formulaCount,
    nextOrdinal: ordinal,
  };
}

interface RowBlockContext {
  descriptor: WorkbookSheetDescriptor;
  sheetCount: number;
  rowNumber: number;
  ordinal: number;
  documentId: string | null;
  subjectId?: string;
  periodId?: string;
}

function buildTableRowBlock(
  valueCells: ExtractedXlsxCell[],
  ctx: RowBlockContext,
): ExtractedXlsxBlock {
  const { descriptor, sheetCount, rowNumber, ordinal, documentId } = ctx;
  const firstVal = valueCells[0]!;
  const lastVal = valueCells[valueCells.length - 1]!;
  const blockRange =
    firstVal.address === lastVal.address
      ? firstVal.address
      : `${firstVal.address}:${lastVal.address}`;
  const blockSheetRange = formatSheetRange(descriptor.name, blockRange);
  const isSingleCell = valueCells.length === 1;
  const rowHasFormulas = valueCells.some((c) => c.formula !== null);

  const sourceLocator: XlsxSourceLocator = {
    format: XlsxBlockMeta.FORMAT_XLSX,
    sheetName: descriptor.name,
    sheetIndex: descriptor.sheetIndex,
    sheetCount,
    row: rowNumber,
    rowStart: rowNumber,
    rowEnd: rowNumber,
    columnStart: firstVal.column,
    columnEnd: lastVal.column,
    cell: isSingleCell ? firstVal.address : null,
    cells: valueCells.map((c) => c.address),
    range: blockRange,
    sheetRange: blockSheetRange,
    localizer: `sheet:${blockSheetRange}`,
    locator: isSingleCell
      ? `sheet "${descriptor.name}", row ${rowNumber}, cell ${firstVal.address}`
      : `sheet "${descriptor.name}", row ${rowNumber}, range ${blockRange}`,
    kind: XlsxBlockMeta.KIND_TABLE_ROW,
    ...(rowHasFormulas
      ? {
          formulaPolicy: XLSX_FORMULA_POLICY,
          recalculated: false as const,
        }
      : {}),
    documentId,
    ...(ctx.subjectId ? { subjectId: ctx.subjectId } : {}),
    ...(ctx.periodId ? { periodId: ctx.periodId } : {}),
  };

  const text = valueCells
    .map((cell) => `${cell.address}: ${cell.value}`)
    .join(' | ');

  return {
    ordinal,
    blockType: XlsxBlockMeta.BLOCK_TYPE_TABLE,
    kind: XlsxBlockMeta.KIND_TABLE_ROW,
    text,
    sheetName: descriptor.name,
    sheetIndex: descriptor.sheetIndex,
    row: rowNumber,
    range: blockRange,
    sourceLocator,
  };
}

interface FormulaBlockContext {
  descriptor: WorkbookSheetDescriptor;
  sheetCount: number;
  ordinal: number;
  documentId: string | null;
  subjectId?: string;
  periodId?: string;
}

function buildFormulaBlock(
  cell: ExtractedXlsxCell,
  ctx: FormulaBlockContext,
): ExtractedXlsxBlock {
  const { descriptor, sheetCount, ordinal, documentId } = ctx;
  const cellSheetRange = formatSheetRange(descriptor.name, cell.address);
  const formulaText = cell.hasCachedValue
    ? `${cell.formula} [stored_value: ${cell.cachedValue}]`
    : `${cell.formula} [stored_value: unavailable]`;

  const sourceLocator: XlsxSourceLocator = {
    format: XlsxBlockMeta.FORMAT_XLSX,
    sheetName: descriptor.name,
    sheetIndex: descriptor.sheetIndex,
    sheetCount,
    row: cell.row,
    rowStart: cell.row,
    rowEnd: cell.row,
    columnStart: cell.column,
    columnEnd: cell.column,
    cell: cell.address,
    cells: [cell.address],
    range: cell.address,
    sheetRange: cellSheetRange,
    localizer: `sheet:${cellSheetRange}`,
    locator: `sheet "${descriptor.name}", row ${cell.row}, cell ${cell.address}`,
    kind: XlsxBlockMeta.KIND_FORMULA_CELL,
    formulaPolicy: XLSX_FORMULA_POLICY,
    hasCachedValue: cell.hasCachedValue,
    recalculated: false,
    flaggedFormula: cell.flaggedFormula,
    documentId,
    ...(ctx.subjectId ? { subjectId: ctx.subjectId } : {}),
    ...(ctx.periodId ? { periodId: ctx.periodId } : {}),
  };

  return {
    ordinal,
    blockType: XlsxBlockMeta.BLOCK_TYPE_FORMULA,
    kind: XlsxBlockMeta.KIND_FORMULA_CELL,
    text: formulaText,
    sheetName: descriptor.name,
    sheetIndex: descriptor.sheetIndex,
    row: cell.row,
    range: cell.address,
    sourceLocator,
  };
}
