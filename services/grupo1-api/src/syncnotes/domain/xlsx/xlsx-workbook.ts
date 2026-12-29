import type { XlsxSheetState } from '../xlsx-extraction.types.js';
import {
  InternalXlsxParseError,
  type ParsedRelationship,
  type StylesInfo,
  type WorkbookSheetDescriptor,
  type ZipArchive,
} from './xlsx-errors.js';
import {
  MACRO_CONTENT_TYPE_PATTERNS,
  MACRO_PATH_PATTERNS,
  MACRO_REL_TYPE_PATTERNS,
  XlsxParserErrorCode,
  XlsxParserErrorMessage,
  XlsxParserMessageBuilder,
  XlsxPartPath,
} from './xlsx-parser.constants.js';
import {
  decodeXmlText,
  extractTextRuns,
  parseRelationshipsXml,
  parseXmlAttributes,
  resolveRelativeZipPath,
} from './xlsx-xml.js';
import { readOptionalXmlEntry } from './xlsx-zip.js';

/** Rejects archives containing VBA, macro sheet, dialog sheet, or ActiveX entries. */
export function assertNoMacroArchiveEntries(archive: ZipArchive): void {
  for (const entryName of archive.entries.keys()) {
    if (MACRO_PATH_PATTERNS.some((pattern) => pattern.test(entryName))) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_MACROS_NOT_ALLOWED,
        XlsxParserMessageBuilder.macroArchiveEntry(entryName),
      );
    }
  }
}

/** Rejects `[Content_Types].xml` declarations referencing macro or ActiveX types. */
export function assertNoMacroContentTypes(contentTypesXml: string): void {
  if (!/<Types\b/i.test(contentTypesXml)) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.INVALID_CONTENT_TYPES,
    );
  }
  const tagRegex = /<(?:Default|Override)\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(contentTypesXml)) !== null) {
    const attrs = parseXmlAttributes(match[1] ?? '');
    const contentType = attrs.ContentType ?? '';
    const partName = attrs.PartName ?? '';
    if (
      MACRO_CONTENT_TYPE_PATTERNS.some((pattern) =>
        pattern.test(contentType),
      ) ||
      MACRO_PATH_PATTERNS.some((pattern) => pattern.test(partName))
    ) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_MACROS_NOT_ALLOWED,
        XlsxParserErrorMessage.MACRO_CONTENT_TYPES,
      );
    }
  }
}

/** Rejects workbook relationships pointing to macro or ActiveX targets. */
export function assertNoMacroRelationships(rels: ParsedRelationship[]): void {
  for (const rel of rels) {
    if (
      MACRO_REL_TYPE_PATTERNS.some((pattern) => pattern.test(rel.type)) ||
      MACRO_PATH_PATTERNS.some((pattern) => pattern.test(rel.target))
    ) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_MACROS_NOT_ALLOWED,
        XlsxParserErrorMessage.MACRO_RELATIONSHIPS,
      );
    }
  }
}

/** Resolves the workbook XML path from `_rels/.rels`, defaulting to `xl/workbook.xml`. */
export function resolveWorkbookPath(archive: ZipArchive): string {
  const rootRelsXml = readOptionalXmlEntry(archive, XlsxPartPath.ROOT_RELS);
  if (rootRelsXml) {
    const rootRels = parseRelationshipsXml(rootRelsXml);
    const officeDoc = rootRels.find((rel) =>
      rel.type.toLowerCase().endsWith('/officedocument'),
    );
    if (officeDoc) {
      if (officeDoc.targetMode?.toLowerCase() === 'external') {
        throw new InternalXlsxParseError(
          XlsxParserErrorCode.XLSX_CORRUPT,
          XlsxParserErrorMessage.EXTERNAL_WORKBOOK_TARGET,
        );
      }
      return resolveRelativeZipPath('', officeDoc.target);
    }
  }
  return XlsxPartPath.WORKBOOK;
}

/** Parses sheet descriptors and the 1904 date-system flag from `xl/workbook.xml`. */
export function parseWorkbookXml(
  workbookXml: string,
  maxSheets: number,
): { sheets: WorkbookSheetDescriptor[]; is1904: boolean } {
  if (!/<(?:[a-z0-9_]+:)?workbook\b/i.test(workbookXml)) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.INVALID_WORKBOOK_XML,
    );
  }

  let is1904 = false;
  const wbPrMatch = /<(?:[a-z0-9_]+:)?workbookPr\b([^>]*?)\/?>/i.exec(
    workbookXml,
  );
  if (wbPrMatch) {
    const attrs = parseXmlAttributes(wbPrMatch[1] ?? '');
    const date1904 = attrs.date1904?.toLowerCase();
    is1904 = date1904 === '1' || date1904 === 'true';
  }

  const sheets: WorkbookSheetDescriptor[] = [];
  const sheetRegex = /<(?:[a-z0-9_]+:)?sheet\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = sheetRegex.exec(workbookXml)) !== null) {
    const attrs = parseXmlAttributes(match[1] ?? '');
    const name = attrs.name;
    const sheetId = attrs.sheetId ?? String(sheets.length + 1);
    const relId = attrs['r:id'] ?? attrs.id;
    const rawState = attrs.state;

    if (!name || !relId) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_CORRUPT,
        XlsxParserErrorMessage.MISSING_SHEET_ATTRS,
      );
    }

    const state: XlsxSheetState =
      rawState === 'hidden' || rawState === 'veryHidden' ? rawState : 'visible';

    sheets.push({
      name,
      sheetId,
      relId,
      state,
      sheetIndex: sheets.length + 1,
    });
  }

  if (sheets.length === 0) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.NO_WORKSHEETS,
    );
  }

  if (sheets.length > maxSheets) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_SHEET_LIMIT_EXCEEDED,
      XlsxParserMessageBuilder.sheetLimitExceeded(sheets.length, maxSheets),
    );
  }

  return { sheets, is1904 };
}

/** Loads the shared strings table if present in the workbook package. */
export function loadSharedStrings(
  archive: ZipArchive,
  workbookPath: string,
  workbookRels: ParsedRelationship[],
): string[] {
  const rel = workbookRels.find((r) =>
    r.type.toLowerCase().endsWith('/sharedstrings'),
  );
  const path = rel
    ? resolveRelativeZipPath(workbookPath, rel.target)
    : XlsxPartPath.SHARED_STRINGS;
  const xml = readOptionalXmlEntry(archive, path);
  if (!xml) {
    return [];
  }

  if (!/<(?:[a-z0-9_]+:)?sst\b/i.test(xml)) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.INVALID_SHARED_STRINGS,
    );
  }

  const strings: string[] = [];
  const siRegex = /<(?:[a-z0-9_]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_]+:)?si>/gi;
  let match: RegExpExecArray | null;
  while ((match = siRegex.exec(xml)) !== null) {
    strings.push(extractTextRuns(match[1] ?? ''));
  }
  return strings;
}

/** Loads style number-format mappings from `xl/styles.xml` if present. */
export function loadStyles(
  archive: ZipArchive,
  workbookPath: string,
  workbookRels: ParsedRelationship[],
): StylesInfo {
  const rel = workbookRels.find((r) =>
    r.type.toLowerCase().endsWith('/styles'),
  );
  const path = rel
    ? resolveRelativeZipPath(workbookPath, rel.target)
    : XlsxPartPath.STYLES;
  const xml = readOptionalXmlEntry(archive, path);
  const customNumFmts = new Map<number, string>();
  const cellXfNumFmtIds: number[] = [];

  if (!xml) {
    return { cellXfNumFmtIds, customNumFmts };
  }

  const numFmtRegex = /<(?:[a-z0-9_]+:)?numFmt\b([^>]*?)\/?>/gi;
  let numFmtMatch: RegExpExecArray | null;
  while ((numFmtMatch = numFmtRegex.exec(xml)) !== null) {
    const attrs = parseXmlAttributes(numFmtMatch[1] ?? '');
    const id = Number(attrs.numFmtId);
    const code = attrs.formatCode;
    if (Number.isInteger(id) && code) {
      customNumFmts.set(id, code);
    }
  }

  const cellXfsMatch =
    /<(?:[a-z0-9_]+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_]+:)?cellXfs>/i.exec(
      xml,
    );
  if (cellXfsMatch) {
    const xfRegex =
      /<(?:[a-z0-9_]+:)?xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/(?:[a-z0-9_]+:)?xf>)/gi;
    let xfMatch: RegExpExecArray | null;
    while ((xfMatch = xfRegex.exec(cellXfsMatch[1] ?? '')) !== null) {
      const attrs = parseXmlAttributes(xfMatch[1] ?? '');
      const numFmtId = Number(attrs.numFmtId ?? '0');
      cellXfNumFmtIds.push(Number.isInteger(numFmtId) ? numFmtId : 0);
    }
  }

  return { cellXfNumFmtIds, customNumFmts };
}

/** Loads the document title from `docProps/core.xml` if present and non-empty. */
export function loadCorePropertiesTitle(archive: ZipArchive): string | null {
  const xml = readOptionalXmlEntry(archive, XlsxPartPath.CORE_PROPS);
  if (!xml) {
    return null;
  }
  const titleMatch =
    /<(?:[a-z0-9_]+:)?title\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_]+:)?title>/i.exec(
      xml,
    );
  if (!titleMatch) {
    return null;
  }
  const decoded = decodeXmlText(titleMatch[1] ?? '').trim();
  return decoded.length > 0 ? decoded : null;
}
