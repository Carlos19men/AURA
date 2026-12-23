import type {
  ExtractedXlsxCell,
  XlsxCellDataType,
} from '../xlsx-extraction.types.js';
import { InternalXlsxParseError, type StylesInfo } from './xlsx-errors.js';
import {
  BUILTIN_DATE_NUM_FMT_IDS,
  UNSAFE_FORMULA_DDE_PATTERN,
  UNSAFE_FORMULA_FUNCTION_PATTERN,
  XlsxParserErrorCode,
  XlsxParserLimits,
  XlsxParserMessageBuilder,
} from './xlsx-parser.constants.js';
import {
  decodeOoxmlEscapes,
  decodeXmlText,
  extractTextRuns,
  parseXmlAttributes,
} from './xlsx-xml.js';

/** Parameters required to parse a single worksheet `<c>` cell element. */
export interface ExtractCellParams {
  cellBody: string;
  cellTypeAttr?: string;
  styleAttr?: string;
  address: string;
  row: number;
  column: string;
  columnIndex: number;
  sheetName: string;
  sharedStrings: string[];
  styles: StylesInfo;
  is1904: boolean;
  sharedFormulas: Map<string, string>;
}

/** Extracts a typed cell value and inert formula metadata from a `<c>` XML body. */
export function extractCellFromXml(
  params: ExtractCellParams,
): ExtractedXlsxCell | null {
  const {
    cellBody,
    cellTypeAttr,
    styleAttr,
    address,
    row,
    column,
    columnIndex,
    sheetName,
    sharedStrings,
    styles,
    is1904,
    sharedFormulas,
  } = params;

  const formulaTagMatch =
    /<(?:[a-z0-9_]+:)?f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[a-z0-9_]+:)?f>)/i.exec(
      cellBody,
    );
  const valueTagMatch =
    /<(?:[a-z0-9_]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_]+:)?v>/i.exec(cellBody);
  const inlineStrMatch =
    /<(?:[a-z0-9_]+:)?is\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_]+:)?is>/i.exec(
      cellBody,
    );

  const formulaExpression = formulaTagMatch
    ? parseFormulaTag(formulaTagMatch, sharedFormulas)
    : null;

  const rawValueText =
    valueTagMatch !== null ? decodeXmlText(valueTagMatch[1] ?? '') : null;
  const styleIndex =
    styleAttr !== undefined && /^\d+$/.test(styleAttr.trim())
      ? Number(styleAttr.trim())
      : null;

  const { value: resolvedValue, dataType: resolvedType } = resolveCellValue({
    cellTypeAttr,
    rawValueText,
    inlineStrMatch,
    styleIndex,
    sheetName,
    address,
    sharedStrings,
    styles,
    is1904,
  });

  const normalizedValue =
    resolvedValue !== null ? normalizeCellDisplayText(resolvedValue) : null;

  if (formulaExpression === null) {
    if (normalizedValue === null) {
      return null;
    }
    return {
      address,
      row,
      column,
      columnIndex,
      dataType: resolvedType,
      value: normalizedValue,
      formula: null,
      hasCachedValue: false,
      cachedValue: null,
      recalculated: false,
      flaggedFormula: false,
    };
  }

  const hasCachedValue = normalizedValue !== null;
  const flaggedFormula = isPotentiallyUnsafeFormula(formulaExpression);

  return {
    address,
    row,
    column,
    columnIndex,
    dataType: 'formula',
    value: hasCachedValue ? normalizedValue : null,
    formula: formulaExpression,
    hasCachedValue,
    cachedValue: hasCachedValue ? normalizedValue : null,
    recalculated: false,
    flaggedFormula,
  };
}

function parseFormulaTag(
  formulaTagMatch: RegExpExecArray,
  sharedFormulas: Map<string, string>,
): string {
  const fAttrs = parseXmlAttributes(formulaTagMatch[1] ?? '');
  const rawFormula = decodeXmlText(formulaTagMatch[2] ?? '').trim();
  const sharedIndex = fAttrs.si;

  if (fAttrs.t === 'shared' && sharedIndex !== undefined) {
    if (rawFormula.length > 0) {
      sharedFormulas.set(sharedIndex, rawFormula);
      return normalizeFormulaExpression(rawFormula);
    }
    const master = sharedFormulas.get(sharedIndex);
    return master
      ? normalizeFormulaExpression(master)
      : `=[shared_formula:${sharedIndex}]`;
  }
  if (rawFormula.length > 0) {
    return normalizeFormulaExpression(rawFormula);
  }
  return '=[empty_formula]';
}

interface ResolveCellValueParams {
  cellTypeAttr?: string;
  rawValueText: string | null;
  inlineStrMatch: RegExpExecArray | null;
  styleIndex: number | null;
  sheetName: string;
  address: string;
  sharedStrings: string[];
  styles: StylesInfo;
  is1904: boolean;
}

function resolveCellValue(params: ResolveCellValueParams): {
  value: string | null;
  dataType: XlsxCellDataType;
} {
  const {
    cellTypeAttr,
    rawValueText,
    inlineStrMatch,
    styleIndex,
    sheetName,
    address,
    sharedStrings,
    styles,
    is1904,
  } = params;

  if (cellTypeAttr === 's') {
    if (rawValueText !== null && rawValueText.trim().length > 0) {
      const idx = Number(rawValueText.trim());
      if (
        !Number.isInteger(idx) ||
        idx < 0 ||
        idx >= sharedStrings.length
      ) {
        throw new InternalXlsxParseError(
          XlsxParserErrorCode.XLSX_CORRUPT,
          XlsxParserMessageBuilder.invalidSharedStringIndex(
            rawValueText,
            sheetName,
            address,
          ),
        );
      }
      return { value: sharedStrings[idx]!, dataType: 'string' };
    }
    return { value: null, dataType: 'string' };
  }

  if (cellTypeAttr === 'inlineStr') {
    if (inlineStrMatch) {
      return {
        value: extractTextRuns(inlineStrMatch[1] ?? ''),
        dataType: 'string',
      };
    }
    return { value: null, dataType: 'string' };
  }

  if (cellTypeAttr === 'str') {
    if (rawValueText !== null) {
      return { value: decodeOoxmlEscapes(rawValueText), dataType: 'string' };
    }
    return { value: null, dataType: 'string' };
  }

  if (cellTypeAttr === 'b') {
    if (rawValueText !== null && rawValueText.trim().length > 0) {
      const normalized = rawValueText.trim().toLowerCase();
      return {
        value: normalized === '1' || normalized === 'true' ? 'TRUE' : 'FALSE',
        dataType: 'boolean',
      };
    }
    return { value: null, dataType: 'string' };
  }

  if (cellTypeAttr === 'e') {
    if (rawValueText !== null && rawValueText.trim().length > 0) {
      return { value: rawValueText.trim(), dataType: 'error' };
    }
    return { value: null, dataType: 'string' };
  }

  if (cellTypeAttr === 'd') {
    if (rawValueText !== null && rawValueText.trim().length > 0) {
      return { value: rawValueText.trim(), dataType: 'date' };
    }
    return { value: null, dataType: 'string' };
  }

  if (rawValueText !== null && rawValueText.trim().length > 0) {
    const trimmed = rawValueText.trim();
    const numeric = Number(trimmed);
    if (
      Number.isFinite(numeric) &&
      styleIndex !== null &&
      isDateStyle(styleIndex, styles)
    ) {
      return {
        value: formatExcelSerialDate(numeric, is1904),
        dataType: 'date',
      };
    }
    return {
      value: trimmed,
      dataType: Number.isFinite(numeric) ? 'number' : 'string',
    };
  }

  return { value: null, dataType: 'string' };
}

function normalizeFormulaExpression(rawFormula: string): string {
  const cleaned = rawFormula.replace(/\r\n?/g, '\n').trim();
  return cleaned.startsWith('=') ? cleaned : `=${cleaned}`;
}

function isPotentiallyUnsafeFormula(formula: string): boolean {
  return (
    UNSAFE_FORMULA_FUNCTION_PATTERN.test(formula) ||
    UNSAFE_FORMULA_DDE_PATTERN.test(formula)
  );
}

/** Checks whether a stored cell value matches a known Excel error literal. */
export function isSpreadsheetErrorLiteral(value: string): boolean {
  return /^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|GETTING_DATA|SPILL!|CALC!)$/i.test(
    value.trim(),
  );
}

function normalizeCellDisplayText(value: string): string | null {
  const normalized = value.replace(/\r\n?/g, '\n').trim();
  return normalized.length > 0 ? normalized : null;
}

function isDateStyle(styleIndex: number, styles: StylesInfo): boolean {
  const numFmtId = styles.cellXfNumFmtIds[styleIndex];
  if (numFmtId === undefined) {
    return false;
  }
  if (BUILTIN_DATE_NUM_FMT_IDS.has(numFmtId)) {
    return true;
  }
  const customCode = styles.customNumFmts.get(numFmtId);
  if (!customCode) {
    return false;
  }
  const stripped = customCode
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\./g, '')
    .toLowerCase();
  if (/[0#?%e]/.test(stripped) && !/[yd]/.test(stripped)) {
    return false;
  }
  return /[yd]/.test(stripped) || /(?:h|s)/.test(stripped);
}

function formatExcelSerialDate(serial: number, is1904: boolean): string {
  const epochMs = is1904
    ? Date.UTC(1904, 0, 1)
    : Date.UTC(1899, 11, 30);
  const wholeDays = Math.trunc(serial);
  const fractionalDay = serial - wholeDays;
  const adjustedDays =
    !is1904 && wholeDays < XlsxParserLimits.EXCEL_1900_LEAP_BUG_DAY
      ? wholeDays + 1
      : wholeDays;
  const totalSeconds = Math.round(
    fractionalDay * XlsxParserLimits.SECONDS_PER_DAY,
  );
  const date = new Date(
    epochMs +
      adjustedDays * XlsxParserLimits.MS_PER_DAY +
      totalSeconds * XlsxParserLimits.MS_PER_SECOND,
  );

  if (Number.isNaN(date.getTime())) {
    return String(serial);
  }

  const iso = date.toISOString();
  return totalSeconds === 0 ? iso.slice(0, 10) : iso.slice(0, 19) + 'Z';
}
