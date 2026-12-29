import {
  type ExtractedXlsxBlock,
  type ExtractedXlsxSheet,
  type RawXlsxExtractionResult,
  XLSX_FORMULA_POLICY,
  type XlsxExtractionErrorCode,
  type XlsxExtractionOptions,
  type XlsxExtractionWarning,
} from '../xlsx-extraction.types.js';
import {
  InternalXlsxParseError,
  type ParsedRelationship,
} from './xlsx-errors.js';
import {
  getMaxXlsxSheets,
  getMaxXlsxUncompressedBytes,
} from './xlsx-limits.js';
import {
  XlsxParserErrorCode,
  XlsxParserErrorMessage,
  XlsxParserMessageBuilder,
  XlsxParserWarningCode,
  XlsxPartPath,
  XlsxResultStatus,
} from './xlsx-parser.constants.js';
import {
  assertNoMacroArchiveEntries,
  assertNoMacroContentTypes,
  assertNoMacroRelationships,
  loadCorePropertiesTitle,
  loadSharedStrings,
  loadStyles,
  parseWorkbookXml,
  resolveWorkbookPath,
} from './xlsx-workbook.js';
import { parseWorksheetXml } from './xlsx-worksheet.js';
import {
  buildRelsPath,
  parseRelationshipsXml,
  resolveRelativeZipPath,
} from './xlsx-xml.js';
import { parseZipArchive, readRequiredXmlEntry } from './xlsx-zip.js';

/**
 * Pure, decoupled, zero-execution XLSX extraction from raw workbook bytes.
 *
 * Security and fidelity guarantees (SN-08):
 * - Rejects legacy `.xls` binary files (`XLSX_LEGACY_XLS_NOT_SUPPORTED`).
 * - Rejects encrypted/password-protected workbooks (`XLSX_ENCRYPTED`).
 * - Rejects macro-enabled workbooks or embedded VBA/XLM parts (`XLSX_MACROS_NOT_ALLOWED`).
 * - Rejects DTD/XXE declarations and corrupt/truncated ZIP archives (`XLSX_CORRUPT`).
 * - Never executes or recalculates formulas; applies `XLSX_FORMULA_POLICY`
 *   (`stored_value_no_recalculation`) to preserve stored cached values only.
 * - Never invents text for empty cells, empty rows, or empty sheets.
 */
export function extractXlsxContent(
  input: Buffer | Uint8Array,
  options: XlsxExtractionOptions = {},
): RawXlsxExtractionResult {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const documentId = options.documentId ?? null;
  const fallbackTitle = options.fallbackTitle?.trim() || null;
  const subjectId = options.subjectId?.trim() || undefined;
  const periodId = options.periodId?.trim() || undefined;
  const maxSheets = getMaxXlsxSheets(options.maxSheets);
  const maxUncompressedBytes = getMaxXlsxUncompressedBytes(
    options.maxUncompressedBytes,
  );

  try {
    validateDeclaredMetadataFlags(options.declaredMetadata);

    const archive = parseZipArchive(buffer, maxUncompressedBytes);
    assertNoMacroArchiveEntries(archive);

    const contentTypesXml = readRequiredXmlEntry(
      archive,
      XlsxPartPath.CONTENT_TYPES,
    );
    assertNoMacroContentTypes(contentTypesXml);

    const workbookPath = resolveWorkbookPath(archive);
    const workbookXml = readRequiredXmlEntry(archive, workbookPath);
    const { sheets: sheetDescriptors, is1904 } = parseWorkbookXml(
      workbookXml,
      maxSheets,
    );

    const workbookRelsPath = buildRelsPath(workbookPath);
    const workbookRelsXml = readRequiredXmlEntry(archive, workbookRelsPath);
    const workbookRels = parseRelationshipsXml(workbookRelsXml);
    assertNoMacroRelationships(workbookRels);

    const relMap = new Map<string, ParsedRelationship>();
    for (const rel of workbookRels) {
      relMap.set(rel.id, rel);
    }

    const sharedStrings = loadSharedStrings(archive, workbookPath, workbookRels);
    const styles = loadStyles(archive, workbookPath, workbookRels);
    const coreTitle = loadCorePropertiesTitle(archive);
    const resolvedTitle = coreTitle ?? fallbackTitle;

    const sheetCount = sheetDescriptors.length;
    const extractedSheets: ExtractedXlsxSheet[] = [];
    const allBlocks: ExtractedXlsxBlock[] = [];
    const emptySheets: string[] = [];
    const formulasWithoutCachedValue: string[] = [];
    const flaggedFormulaCells: string[] = [];
    const formulaErrorCells: string[] = [];

    let totalRows = 0;
    let totalCells = 0;
    let totalFormulas = 0;
    let ordinal = 0;

    for (const descriptor of sheetDescriptors) {
      const rel = relMap.get(descriptor.relId);
      if (!rel) {
        throw new InternalXlsxParseError(
          XlsxParserErrorCode.XLSX_CORRUPT,
          XlsxParserMessageBuilder.missingWorksheetRel(
            descriptor.relId,
            descriptor.name,
          ),
        );
      }

      if (rel.targetMode?.toLowerCase() === 'external') {
        throw new InternalXlsxParseError(
          XlsxParserErrorCode.XLSX_CORRUPT,
          XlsxParserMessageBuilder.externalWorksheetTarget(descriptor.name),
        );
      }

      const sheetPath = resolveRelativeZipPath(workbookPath, rel.target);
      const sheetXml = readRequiredXmlEntry(archive, sheetPath);
      const parsedSheet = parseWorksheetXml({
        sheetXml,
        descriptor,
        sheetCount,
        sharedStrings,
        styles,
        is1904,
        documentId,
        subjectId,
        periodId,
        startingOrdinal: ordinal,
      });

      ordinal = parsedSheet.nextOrdinal;
      extractedSheets.push(parsedSheet.sheet);
      allBlocks.push(...parsedSheet.sheet.blocks);
      totalRows += parsedSheet.sheet.rowCount;
      totalCells += parsedSheet.sheet.cellCount;
      totalFormulas += parsedSheet.sheet.formulaCount;

      if (!parsedSheet.sheet.hasContent) {
        emptySheets.push(descriptor.name);
      }
      formulasWithoutCachedValue.push(
        ...parsedSheet.formulasWithoutCachedValue,
      );
      flaggedFormulaCells.push(...parsedSheet.flaggedFormulaCells);
      formulaErrorCells.push(...parsedSheet.formulaErrorCells);
    }

    const warnings = buildExtractionWarnings(
      emptySheets,
      formulasWithoutCachedValue,
      flaggedFormulaCells,
      formulaErrorCells,
    );

    if (allBlocks.length === 0) {
      return {
        status: XlsxResultStatus.INSUFFICIENT_CONTENT,
        title: resolvedTitle,
        formulaPolicy: XLSX_FORMULA_POLICY,
        sheetCount,
        sheets: extractedSheets,
        emptySheets,
        totalRows: 0,
        totalCells: 0,
        totalFormulas: 0,
        blocks: [],
        requiresReview: true,
        warnings,
        error: {
          code: XlsxParserErrorCode.XLSX_NO_CONTENT,
          message: XlsxParserErrorMessage.NO_CONTENT,
        },
      };
    }

    return {
      status: XlsxResultStatus.EXTRACTED,
      title: resolvedTitle,
      formulaPolicy: XLSX_FORMULA_POLICY,
      sheetCount,
      sheets: extractedSheets,
      emptySheets,
      totalRows,
      totalCells,
      totalFormulas,
      blocks: allBlocks,
      requiresReview: warnings.length > 0,
      warnings,
      error: null,
    };
  } catch (error) {
    if (error instanceof InternalXlsxParseError) {
      return buildFailedResult(fallbackTitle, error.code, error.message);
    }

    const message =
      error instanceof Error && error.message.trim().length > 0
        ? error.message.trim()
        : XlsxParserErrorMessage.UNEXPECTED_ERROR;
    return buildFailedResult(
      fallbackTitle,
      XlsxParserErrorCode.XLSX_EXTRACTION_FAILED,
      message,
    );
  }
}

function validateDeclaredMetadataFlags(
  metadata?: Record<string, unknown> | null,
): void {
  if (!metadata || typeof metadata !== 'object') {
    return;
  }
  if (metadata.corrupted === true) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.METADATA_CORRUPTED,
    );
  }
  if (metadata.encrypted === true || metadata.passwordProtected === true) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_ENCRYPTED,
      XlsxParserErrorMessage.ENCRYPTED_UNSUPPORTED,
    );
  }
  if (metadata.hasMacros === true) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_MACROS_NOT_ALLOWED,
      XlsxParserErrorMessage.MACROS_NOT_ALLOWED,
    );
  }
}

function buildExtractionWarnings(
  emptySheets: string[],
  formulasWithoutCachedValue: string[],
  flaggedFormulaCells: string[],
  formulaErrorCells: string[],
): XlsxExtractionWarning[] {
  const warnings: XlsxExtractionWarning[] = [];
  if (emptySheets.length > 0) {
    warnings.push({
      code: XlsxParserWarningCode.XLSX_EMPTY_SHEETS,
      message: XlsxParserMessageBuilder.emptySheetsWarning(emptySheets),
      sheets: emptySheets,
    });
  }
  if (formulasWithoutCachedValue.length > 0) {
    warnings.push({
      code: XlsxParserWarningCode.XLSX_FORMULA_WITHOUT_CACHED_VALUE,
      message: XlsxParserMessageBuilder.formulasWithoutCachedValueWarning(
        formulasWithoutCachedValue,
      ),
      cells: formulasWithoutCachedValue,
    });
  }
  if (flaggedFormulaCells.length > 0) {
    warnings.push({
      code: XlsxParserWarningCode.XLSX_UNSAFE_FORMULA_FLAGGED,
      message:
        XlsxParserMessageBuilder.unsafeFormulaWarning(flaggedFormulaCells),
      cells: flaggedFormulaCells,
    });
  }
  if (formulaErrorCells.length > 0) {
    warnings.push({
      code: XlsxParserWarningCode.XLSX_FORMULA_ERROR_VALUE,
      message:
        XlsxParserMessageBuilder.formulaErrorWarning(formulaErrorCells),
      cells: formulaErrorCells,
    });
  }
  return warnings;
}

function buildFailedResult(
  title: string | null,
  code: XlsxExtractionErrorCode,
  message: string,
): RawXlsxExtractionResult {
  return {
    status: XlsxResultStatus.FAILED,
    title,
    formulaPolicy: XLSX_FORMULA_POLICY,
    sheetCount: 0,
    sheets: [],
    emptySheets: [],
    totalRows: 0,
    totalCells: 0,
    totalFormulas: 0,
    blocks: [],
    requiresReview: false,
    warnings: [],
    error: { code, message },
  };
}
