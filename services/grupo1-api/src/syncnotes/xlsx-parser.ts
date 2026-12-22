import { inflateRawSync } from 'node:zlib';
import { DEFAULT_MAX_XLSX_SHEETS } from './import-validation.js';
import {
  ExtractedXlsxBlock,
  ExtractedXlsxCell,
  ExtractedXlsxRow,
  ExtractedXlsxSheet,
  RawXlsxExtractionResult,
  XLSX_FORMULA_POLICY,
  XlsxCellDataType,
  XlsxExtractionErrorCode,
  XlsxExtractionOptions,
  XlsxExtractionWarning,
  XlsxSheetState,
  XlsxSourceLocator,
} from './xlsx-extraction.types.js';

export const DEFAULT_MAX_XLSX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 4096;

const OLE2_MAGIC = Buffer.from([
  0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1,
]);
const ENCRYPTION_INFO_UTF16LE = Buffer.from('EncryptionInfo', 'utf16le');
const ENCRYPTED_PACKAGE_UTF16LE = Buffer.from('EncryptedPackage', 'utf16le');

const BUILTIN_DATE_NUM_FMT_IDS = new Set<number>([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47,
]);

const MACRO_PATH_PATTERNS = [
  /(?:^|\/)vbaproject\.bin$/i,
  /(?:^|\/)vbadata\.xml$/i,
  /(?:^|\/)vbaprojectsignature\.bin$/i,
  /(?:^|\/)macrosheets\//i,
  /(?:^|\/)dialogsheets\//i,
  /(?:^|\/)activex\//i,
];

const MACRO_CONTENT_TYPE_PATTERNS = [
  /macroenabled/i,
  /vbaproject/i,
  /macrosheet/i,
  /activex/i,
];

const MACRO_REL_TYPE_PATTERNS = [
  /vbaproject/i,
  /macrosheet/i,
  /dialogsheet/i,
  /activex/i,
];

const UNSAFE_FORMULA_FUNCTION_PATTERN =
  /\b(?:WEBSERVICE|HYPERLINK|CALL|REGISTER\.ID|EXEC|RTD|SQL\.REQUEST|IMPORTXML|IMPORTDATA|IMPORTHTML|IMPORTFEED|IMPORTRANGE|FILTERXML)\s*\(/i;
const UNSAFE_FORMULA_DDE_PATTERN =
  /^[=+\-@]\s*(?:cmd|powershell|mshta|wscript|cscript|dde)\b|['"]?\s*\|\s*['"]/i;

const CRC32_TABLE = buildCrc32Table();

interface ZipArchive {
  entries: Map<string, Buffer>;
  entriesLower: Map<string, string>;
}

interface WorkbookSheetDescriptor {
  name: string;
  sheetId: string;
  relId: string;
  state: XlsxSheetState;
  sheetIndex: number;
}

interface ParsedRelationship {
  id: string;
  type: string;
  target: string;
  targetMode: string | null;
}

interface StylesInfo {
  cellXfNumFmtIds: number[];
  customNumFmts: Map<number, string>;
}

class InternalXlsxParseError extends Error {
  readonly code: XlsxExtractionErrorCode;

  constructor(code: XlsxExtractionErrorCode, message: string) {
    super(message);
    this.name = 'InternalXlsxParseError';
    this.code = code;
  }
}

export function getMaxXlsxSheets(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override > 0
  ) {
    return override;
  }
  return parsePositiveIntEnv(
    'SYNCNOTES_MAX_XLSX_SHEETS',
    DEFAULT_MAX_XLSX_SHEETS,
  );
}

export function getMaxXlsxUncompressedBytes(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override > 0
  ) {
    return override;
  }
  return parsePositiveIntEnv(
    'SYNCNOTES_MAX_XLSX_UNCOMPRESSED_BYTES',
    DEFAULT_MAX_XLSX_UNCOMPRESSED_BYTES,
  );
}

export function columnIndexToLetters(columnIndex: number): string {
  let index = columnIndex;
  let letters = '';
  while (index > 0) {
    const remainder = (index - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    index = Math.floor((index - 1) / 26);
  }
  return letters || 'A';
}

export function columnLettersToIndex(letters: string): number {
  let index = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    const code = upper.charCodeAt(i);
    if (code < 65 || code > 90) {
      throw new InternalXlsxParseError(
        'XLSX_CORRUPT',
        `Invalid column reference "${letters}" in worksheet`,
      );
    }
    index = index * 26 + (code - 64);
  }
  return index;
}

export function formatSheetRange(sheetName: string, range: string): string {
  if (/^[A-Za-z0-9_]+$/.test(sheetName)) {
    return `${sheetName}!${range}`;
  }
  return `'${sheetName.replace(/'/g, "''")}'!${range}`;
}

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

    const contentTypesXml = readRequiredXmlEntry(archive, '[Content_Types].xml');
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
          'XLSX_CORRUPT',
          `Worksheet relationship "${descriptor.relId}" for sheet "${descriptor.name}" was not found`,
        );
      }

      if (rel.targetMode?.toLowerCase() === 'external') {
        throw new InternalXlsxParseError(
          'XLSX_CORRUPT',
          `External worksheet target for sheet "${descriptor.name}" is not allowed`,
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

    const warnings: XlsxExtractionWarning[] = [];
    if (emptySheets.length > 0) {
      warnings.push({
        code: 'XLSX_EMPTY_SHEETS',
        message: `Empty sheet(s) without populated cells skipped without inventing content: ${emptySheets.join(', ')}`,
        sheets: emptySheets,
      });
    }
    if (formulasWithoutCachedValue.length > 0) {
      warnings.push({
        code: 'XLSX_FORMULA_WITHOUT_CACHED_VALUE',
        message: `Formula cell(s) have no stored cached value and were not recalculated: ${formulasWithoutCachedValue.join(', ')}`,
        cells: formulasWithoutCachedValue,
      });
    }
    if (flaggedFormulaCells.length > 0) {
      warnings.push({
        code: 'XLSX_UNSAFE_FORMULA_FLAGGED',
        message: `Potentially unsafe or external formula(s) were kept inert and never executed: ${flaggedFormulaCells.join(', ')}`,
        cells: flaggedFormulaCells,
      });
    }
    if (formulaErrorCells.length > 0) {
      warnings.push({
        code: 'XLSX_FORMULA_ERROR_VALUE',
        message: `Formula cell(s) contain stored spreadsheet error values preserved without recalculation: ${formulaErrorCells.join(', ')}`,
        cells: formulaErrorCells,
      });
    }

    if (allBlocks.length === 0) {
      return {
        status: 'insufficient_content',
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
          code: 'XLSX_NO_CONTENT',
          message:
            'Workbook contains no populated cells across any worksheet; no placeholder content was invented',
        },
      };
    }

    return {
      status: 'extracted',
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
      return {
        status: 'failed',
        title: fallbackTitle,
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
        error: {
          code: error.code,
          message: error.message,
        },
      };
    }

    const message =
      error instanceof Error && error.message.trim().length > 0
        ? error.message.trim()
        : 'Unexpected error during XLSX extraction';
    return {
      status: 'failed',
      title: fallbackTitle,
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
      error: {
        code: 'XLSX_EXTRACTION_FAILED',
        message,
      },
    };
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
      'XLSX_CORRUPT',
      'Declared metadata indicates the workbook is corrupted',
    );
  }
  if (metadata.encrypted === true || metadata.passwordProtected === true) {
    throw new InternalXlsxParseError(
      'XLSX_ENCRYPTED',
      'Encrypted or password-protected XLSX workbooks are not supported',
    );
  }
  if (metadata.hasMacros === true) {
    throw new InternalXlsxParseError(
      'XLSX_MACROS_NOT_ALLOWED',
      'Workbooks containing macros are not allowed',
    );
  }
}

function parseZipArchive(
  buffer: Buffer,
  maxUncompressedBytes: number,
): ZipArchive {
  if (buffer.length === 0) {
    throw new InternalXlsxParseError('XLSX_CORRUPT', 'XLSX content is empty');
  }

  if (
    buffer.length >= OLE2_MAGIC.length &&
    buffer.subarray(0, OLE2_MAGIC.length).equals(OLE2_MAGIC)
  ) {
    if (
      buffer.includes(ENCRYPTION_INFO_UTF16LE) ||
      buffer.includes(ENCRYPTED_PACKAGE_UTF16LE)
    ) {
      throw new InternalXlsxParseError(
        'XLSX_ENCRYPTED',
        'Encrypted or password-protected XLSX workbooks are not supported',
      );
    }
    throw new InternalXlsxParseError(
      'XLSX_LEGACY_XLS_NOT_SUPPORTED',
      'Legacy .xls binary workbooks are not supported; only .xlsx OpenXML workbooks are allowed',
    );
  }

  if (buffer.length < 22) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      'Invalid or truncated XLSX archive',
    );
  }

  const eocdOffset = findZipEocdOffset(buffer);
  if (eocdOffset === -1) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      'Invalid XLSX archive: missing ZIP end of central directory',
    );
  }

  const diskNumber = buffer.readUInt16LE(eocdOffset + 4);
  const cdDiskNumber = buffer.readUInt16LE(eocdOffset + 6);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (
    diskNumber !== 0 ||
    cdDiskNumber !== 0 ||
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      'Multi-disk or ZIP64 archives are not supported',
    );
  }

  if (totalEntries === 0) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      'XLSX archive contains no entries',
    );
  }

  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      `XLSX archive entry count (${totalEntries}) exceeds safety limit`,
    );
  }

  if (cdOffset + cdSize > eocdOffset) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      'Corrupt XLSX central directory bounds',
    );
  }

  const entries = new Map<string, Buffer>();
  const entriesLower = new Map<string, string>();
  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > cdOffset + cdSize) {
      throw new InternalXlsxParseError(
        'XLSX_CORRUPT',
        'Truncated XLSX central directory entry',
      );
    }

    const signature = buffer.readUInt32LE(cursor);
    if (signature !== 0x02014b50) {
      throw new InternalXlsxParseError(
        'XLSX_CORRUPT',
        'Invalid XLSX central directory entry signature',
      );
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const expectedCrc32 = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    if ((flags & 0x1) !== 0) {
      throw new InternalXlsxParseError(
        'XLSX_ENCRYPTED',
        'Encrypted XLSX ZIP entries are not supported',
      );
    }

    const headerEnd = cursor + 46 + fileNameLength + extraLength + commentLength;
    if (headerEnd > cdOffset + cdSize) {
      throw new InternalXlsxParseError(
        'XLSX_CORRUPT',
        'Central directory entry extends beyond central directory',
      );
    }

    const rawName = buffer
      .subarray(cursor + 46, cursor + 46 + fileNameLength)
      .toString('utf8');
    cursor = headerEnd;

    const normalizedName = normalizeZipEntryName(rawName);
    if (normalizedName.endsWith('/')) {
      continue;
    }

    if (
      uncompressedSize > maxUncompressedBytes ||
      totalUncompressed + uncompressedSize > maxUncompressedBytes
    ) {
      throw new InternalXlsxParseError(
        'XLSX_CORRUPT',
        `XLSX uncompressed content exceeds safety limit of ${maxUncompressedBytes} bytes`,
      );
    }

    if (localHeaderOffset + 30 > buffer.length) {
      throw new InternalXlsxParseError(
        'XLSX_CORRUPT',
        `Truncated local header for entry "${normalizedName}"`,
      );
    }

    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new InternalXlsxParseError(
        'XLSX_CORRUPT',
        `Invalid local header signature for entry "${normalizedName}"`,
      );
    }

    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > buffer.length) {
      throw new InternalXlsxParseError(
        'XLSX_CORRUPT',
        `Truncated compressed data for entry "${normalizedName}"`,
      );
    }

    const compressedSlice = buffer.subarray(dataStart, dataEnd);
    let data: Buffer;

    if (compressionMethod === 0) {
      if (compressedSlice.length !== uncompressedSize) {
        throw new InternalXlsxParseError(
          'XLSX_CORRUPT',
          `Stored entry size mismatch for "${normalizedName}"`,
        );
      }
      data = Buffer.from(compressedSlice);
    } else if (compressionMethod === 8) {
      const remainingBudget = maxUncompressedBytes - totalUncompressed;
      try {
        data = inflateRawSync(compressedSlice, {
          maxOutputLength: remainingBudget,
        });
      } catch {
        throw new InternalXlsxParseError(
          'XLSX_CORRUPT',
          `Failed to decompress XLSX entry "${normalizedName}"`,
        );
      }
      if (data.length !== uncompressedSize) {
        throw new InternalXlsxParseError(
          'XLSX_CORRUPT',
          `Decompressed size mismatch for "${normalizedName}"`,
        );
      }
    } else {
      throw new InternalXlsxParseError(
        'XLSX_CORRUPT',
        `Unsupported ZIP compression method ${compressionMethod} in "${normalizedName}"`,
      );
    }

    const actualCrc32 = computeCrc32(data);
    if (actualCrc32 !== expectedCrc32) {
      throw new InternalXlsxParseError(
        'XLSX_CORRUPT',
        `CRC-32 checksum mismatch for XLSX entry "${normalizedName}"`,
      );
    }

    totalUncompressed += data.length;
    entries.set(normalizedName, data);
    entriesLower.set(normalizedName.toLowerCase(), normalizedName);
  }

  return { entries, entriesLower };
}

function findZipEocdOffset(buffer: Buffer): number {
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      const commentLength = buffer.readUInt16LE(offset + 20);
      if (offset + 22 + commentLength === buffer.length) {
        return offset;
      }
    }
  }
  return -1;
}

function normalizeZipEntryName(rawName: string): string {
  if (!rawName || rawName.includes('\0')) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      'Invalid ZIP entry name in XLSX archive',
    );
  }
  const normalized = rawName.replace(/\\/g, '/').replace(/^\/+/, '');
  const segments = normalized.split('/');
  if (segments.some((segment) => segment === '..')) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      `Unsafe path traversal entry "${rawName}" in XLSX archive`,
    );
  }
  return normalized;
}

function getArchiveEntry(archive: ZipArchive, path: string): Buffer | undefined {
  const cleaned = path.replace(/^\/+/, '');
  const direct = archive.entries.get(cleaned);
  if (direct) {
    return direct;
  }
  const canonical = archive.entriesLower.get(cleaned.toLowerCase());
  return canonical ? archive.entries.get(canonical) : undefined;
}

function readRequiredXmlEntry(archive: ZipArchive, path: string): string {
  const bytes = getArchiveEntry(archive, path);
  if (!bytes) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      `Required OOXML part "${path}" is missing from XLSX archive`,
    );
  }
  return decodeSafeXml(bytes, path);
}

function readOptionalXmlEntry(archive: ZipArchive, path: string): string | null {
  const bytes = getArchiveEntry(archive, path);
  if (!bytes) {
    return null;
  }
  return decodeSafeXml(bytes, path);
}

function decodeSafeXml(bytes: Buffer, path: string): string {
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '');
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(text)) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      `Disallowed XML DTD or entity declaration detected in "${path}"`,
    );
  }
  return text;
}

function assertNoMacroArchiveEntries(archive: ZipArchive): void {
  for (const entryName of archive.entries.keys()) {
    if (MACRO_PATH_PATTERNS.some((pattern) => pattern.test(entryName))) {
      throw new InternalXlsxParseError(
        'XLSX_MACROS_NOT_ALLOWED',
        `Macro-enabled component "${entryName}" is not allowed in SyncNotes workbooks`,
      );
    }
  }
}

function assertNoMacroContentTypes(contentTypesXml: string): void {
  if (!/<Types\b/i.test(contentTypesXml)) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      'Invalid [Content_Types].xml in XLSX archive',
    );
  }
  const tagRegex = /<(?:Default|Override)\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(contentTypesXml)) !== null) {
    const attrs = parseXmlAttributes(match[1] ?? '');
    const contentType = attrs.ContentType ?? '';
    const partName = attrs.PartName ?? '';
    if (
      MACRO_CONTENT_TYPE_PATTERNS.some((pattern) => pattern.test(contentType)) ||
      MACRO_PATH_PATTERNS.some((pattern) => pattern.test(partName))
    ) {
      throw new InternalXlsxParseError(
        'XLSX_MACROS_NOT_ALLOWED',
        'Macro-enabled workbook content types are not allowed',
      );
    }
  }
}

function assertNoMacroRelationships(rels: ParsedRelationship[]): void {
  for (const rel of rels) {
    if (
      MACRO_REL_TYPE_PATTERNS.some((pattern) => pattern.test(rel.type)) ||
      MACRO_PATH_PATTERNS.some((pattern) => pattern.test(rel.target))
    ) {
      throw new InternalXlsxParseError(
        'XLSX_MACROS_NOT_ALLOWED',
        'Workbook contains disallowed macro or ActiveX relationships',
      );
    }
  }
}

function resolveWorkbookPath(archive: ZipArchive): string {
  const rootRelsXml = readOptionalXmlEntry(archive, '_rels/.rels');
  if (rootRelsXml) {
    const rootRels = parseRelationshipsXml(rootRelsXml);
    const officeDoc = rootRels.find((rel) =>
      rel.type.toLowerCase().endsWith('/officedocument'),
    );
    if (officeDoc) {
      if (officeDoc.targetMode?.toLowerCase() === 'external') {
        throw new InternalXlsxParseError(
          'XLSX_CORRUPT',
          'External workbook relationship target is not allowed',
        );
      }
      return resolveRelativeZipPath('', officeDoc.target);
    }
  }
  return 'xl/workbook.xml';
}

function buildRelsPath(partPath: string): string {
  const cleaned = partPath.replace(/^\/+/, '');
  const lastSlash = cleaned.lastIndexOf('/');
  if (lastSlash === -1) {
    return `_rels/${cleaned}.rels`;
  }
  const dir = cleaned.slice(0, lastSlash);
  const file = cleaned.slice(lastSlash + 1);
  return `${dir}/_rels/${file}.rels`;
}

function resolveRelativeZipPath(basePartPath: string, target: string): string {
  const cleanedTarget = target.replace(/\\/g, '/').trim();
  if (!cleanedTarget) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      'Empty relationship target in XLSX archive',
    );
  }
  if (cleanedTarget.startsWith('/')) {
    return normalizeRelativeSegments(cleanedTarget.slice(1).split('/'));
  }

  const baseDir = basePartPath.includes('/')
    ? basePartPath.slice(0, basePartPath.lastIndexOf('/'))
    : '';
  const combined = baseDir
    ? [...baseDir.split('/'), ...cleanedTarget.split('/')]
    : cleanedTarget.split('/');
  return normalizeRelativeSegments(combined);
}

function normalizeRelativeSegments(segments: string[]): string {
  const stack: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (stack.length === 0) {
        throw new InternalXlsxParseError(
          'XLSX_CORRUPT',
          'Relationship target escapes XLSX archive root',
        );
      }
      stack.pop();
    } else {
      stack.push(segment);
    }
  }
  return stack.join('/');
}

function parseRelationshipsXml(relsXml: string): ParsedRelationship[] {
  const rels: ParsedRelationship[] = [];
  const regex = /<Relationship\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(relsXml)) !== null) {
    const attrs = parseXmlAttributes(match[1] ?? '');
    const id = attrs.Id;
    const type = attrs.Type ?? '';
    const target = attrs.Target ?? '';
    if (id && target) {
      rels.push({
        id,
        type,
        target,
        targetMode: attrs.TargetMode ?? null,
      });
    }
  }
  return rels;
}

function parseWorkbookXml(
  workbookXml: string,
  maxSheets: number,
): { sheets: WorkbookSheetDescriptor[]; is1904: boolean } {
  if (!/<(?:[a-z0-9_]+:)?workbook\b/i.test(workbookXml)) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      'Invalid xl/workbook.xml structure',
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
        'XLSX_CORRUPT',
        'Worksheet entry in workbook.xml is missing name or relationship id',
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
      'XLSX_CORRUPT',
      'Workbook contains no worksheets',
    );
  }

  if (sheets.length > maxSheets) {
    throw new InternalXlsxParseError(
      'XLSX_SHEET_LIMIT_EXCEEDED',
      `Workbook sheet count (${sheets.length}) exceeds the maximum allowed limit of ${maxSheets}`,
    );
  }

  return { sheets, is1904 };
}

function loadSharedStrings(
  archive: ZipArchive,
  workbookPath: string,
  workbookRels: ParsedRelationship[],
): string[] {
  const rel = workbookRels.find((r) =>
    r.type.toLowerCase().endsWith('/sharedstrings'),
  );
  const path = rel
    ? resolveRelativeZipPath(workbookPath, rel.target)
    : 'xl/sharedStrings.xml';
  const xml = readOptionalXmlEntry(archive, path);
  if (!xml) {
    return [];
  }

  if (!/<(?:[a-z0-9_]+:)?sst\b/i.test(xml)) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      'Invalid xl/sharedStrings.xml structure',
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

function loadStyles(
  archive: ZipArchive,
  workbookPath: string,
  workbookRels: ParsedRelationship[],
): StylesInfo {
  const rel = workbookRels.find((r) => r.type.toLowerCase().endsWith('/styles'));
  const path = rel
    ? resolveRelativeZipPath(workbookPath, rel.target)
    : 'xl/styles.xml';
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
    const xfRegex = /<(?:[a-z0-9_]+:)?xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/(?:[a-z0-9_]+:)?xf>)/gi;
    let xfMatch: RegExpExecArray | null;
    while ((xfMatch = xfRegex.exec(cellXfsMatch[1] ?? '')) !== null) {
      const attrs = parseXmlAttributes(xfMatch[1] ?? '');
      const numFmtId = Number(attrs.numFmtId ?? '0');
      cellXfNumFmtIds.push(Number.isInteger(numFmtId) ? numFmtId : 0);
    }
  }

  return { cellXfNumFmtIds, customNumFmts };
}

function loadCorePropertiesTitle(archive: ZipArchive): string | null {
  const xml = readOptionalXmlEntry(archive, 'docProps/core.xml');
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

interface ParseWorksheetParams {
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

interface ParseWorksheetOutput {
  sheet: ExtractedXlsxSheet;
  nextOrdinal: number;
  formulasWithoutCachedValue: string[];
  flaggedFormulaCells: string[];
  formulaErrorCells: string[];
}

function parseWorksheetXml(params: ParseWorksheetParams): ParseWorksheetOutput {
  const {
    sheetXml,
    descriptor,
    sheetCount,
    sharedStrings,
    styles,
    is1904,
    documentId,
    subjectId,
    periodId,
  } = params;

  if (
    !/<(?:[a-z0-9_]+:)?worksheet\b/i.test(sheetXml) ||
    !/<\/(?:[a-z0-9_]+:)?worksheet>/i.test(sheetXml)
  ) {
    throw new InternalXlsxParseError(
      'XLSX_CORRUPT',
      `Malformed worksheet XML for sheet "${descriptor.name}"`,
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
      'XLSX_CORRUPT',
      `Missing or unclosed sheetData in worksheet "${descriptor.name}"`,
    );
  }

  const sheetDataXml = sheetDataBodyMatch?.[1] ?? '';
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
            'XLSX_CORRUPT',
            `Invalid cell address "${cellAttrs.r}" in sheet "${descriptor.name}"`,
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
        // Self-closing <c .../> represents an empty styled/formatted cell: skip without inventing content.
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
        format: 'xlsx',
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
        kind: 'table_row',
        ...(rowHasFormulas
          ? {
              formulaPolicy: XLSX_FORMULA_POLICY,
              recalculated: false as const,
            }
          : {}),
        documentId,
        ...(subjectId ? { subjectId } : {}),
        ...(periodId ? { periodId } : {}),
      };

      const text = valueCells
        .map((cell) => `${cell.address}: ${cell.value}`)
        .join(' | ');

      sheetBlocks.push({
        ordinal,
        blockType: 'TABLE',
        kind: 'table_row',
        text,
        sheetName: descriptor.name,
        sheetIndex: descriptor.sheetIndex,
        row: rowNumber,
        range: blockRange,
        sourceLocator,
      });
      ordinal += 1;
    }

    for (const cell of cells) {
      if (cell.formula === null) {
        continue;
      }
      formulaCount += 1;
      const cellSheetRange = formatSheetRange(descriptor.name, cell.address);
      const formulaText = cell.hasCachedValue
        ? `${cell.formula} [stored_value: ${cell.cachedValue}]`
        : `${cell.formula} [stored_value: unavailable]`;

      const sourceLocator: XlsxSourceLocator = {
        format: 'xlsx',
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
        kind: 'formula_cell',
        formulaPolicy: XLSX_FORMULA_POLICY,
        hasCachedValue: cell.hasCachedValue,
        recalculated: false,
        flaggedFormula: cell.flaggedFormula,
        documentId,
        ...(subjectId ? { subjectId } : {}),
        ...(periodId ? { periodId } : {}),
      };

      sheetBlocks.push({
        ordinal,
        blockType: 'FORMULA',
        kind: 'formula_cell',
        text: formulaText,
        sheetName: descriptor.name,
        sheetIndex: descriptor.sheetIndex,
        row: cell.row,
        range: cell.address,
        sourceLocator,
      });
      ordinal += 1;
    }
  }

  const hasContent = extractedRows.length > 0;
  let usedRange: string | null = null;
  if (hasContent) {
    const startAddr = `${columnIndexToLetters(minCol)}${minRow}`;
    const endAddr = `${columnIndexToLetters(maxCol)}${maxRow}`;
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
      rowCount: extractedRows.length,
      cellCount,
      formulaCount,
      rows: extractedRows,
      blocks: sheetBlocks,
      warning: hasContent ? null : 'SHEET_EMPTY',
    },
    nextOrdinal: ordinal,
    formulasWithoutCachedValue,
    flaggedFormulaCells,
    formulaErrorCells,
  };
}

interface ExtractCellParams {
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

function extractCellFromXml(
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

  let formulaExpression: string | null = null;
  if (formulaTagMatch) {
    const fAttrs = parseXmlAttributes(formulaTagMatch[1] ?? '');
    const rawFormula = decodeXmlText(formulaTagMatch[2] ?? '').trim();
    const sharedIndex = fAttrs.si;

    if (fAttrs.t === 'shared' && sharedIndex !== undefined) {
      if (rawFormula.length > 0) {
        sharedFormulas.set(sharedIndex, rawFormula);
        formulaExpression = normalizeFormulaExpression(rawFormula);
      } else {
        const master = sharedFormulas.get(sharedIndex);
        formulaExpression = master
          ? normalizeFormulaExpression(master)
          : `=[shared_formula:${sharedIndex}]`;
      }
    } else if (rawFormula.length > 0) {
      formulaExpression = normalizeFormulaExpression(rawFormula);
    } else {
      formulaExpression = '=[empty_formula]';
    }
  }

  const rawValueText =
    valueTagMatch !== null ? decodeXmlText(valueTagMatch[1] ?? '') : null;
  const styleIndex =
    styleAttr !== undefined && /^\d+$/.test(styleAttr.trim())
      ? Number(styleAttr.trim())
      : null;

  let resolvedValue: string | null = null;
  let resolvedType: XlsxCellDataType = 'string';

  if (cellTypeAttr === 's') {
    if (rawValueText !== null && rawValueText.trim().length > 0) {
      const idx = Number(rawValueText.trim());
      if (
        !Number.isInteger(idx) ||
        idx < 0 ||
        idx >= sharedStrings.length
      ) {
        throw new InternalXlsxParseError(
          'XLSX_CORRUPT',
          `Invalid shared string index "${rawValueText}" at ${sheetName}!${address}`,
        );
      }
      resolvedValue = sharedStrings[idx]!;
      resolvedType = 'string';
    }
  } else if (cellTypeAttr === 'inlineStr') {
    if (inlineStrMatch) {
      resolvedValue = extractTextRuns(inlineStrMatch[1] ?? '');
      resolvedType = 'string';
    }
  } else if (cellTypeAttr === 'str') {
    if (rawValueText !== null) {
      resolvedValue = decodeOoxmlEscapes(rawValueText);
      resolvedType = 'string';
    }
  } else if (cellTypeAttr === 'b') {
    if (rawValueText !== null && rawValueText.trim().length > 0) {
      const normalized = rawValueText.trim().toLowerCase();
      resolvedValue =
        normalized === '1' || normalized === 'true' ? 'TRUE' : 'FALSE';
      resolvedType = 'boolean';
    }
  } else if (cellTypeAttr === 'e') {
    if (rawValueText !== null && rawValueText.trim().length > 0) {
      resolvedValue = rawValueText.trim();
      resolvedType = 'error';
    }
  } else if (cellTypeAttr === 'd') {
    if (rawValueText !== null && rawValueText.trim().length > 0) {
      resolvedValue = rawValueText.trim();
      resolvedType = 'date';
    }
  } else if (rawValueText !== null && rawValueText.trim().length > 0) {
    const trimmed = rawValueText.trim();
    const numeric = Number(trimmed);
    if (
      Number.isFinite(numeric) &&
      styleIndex !== null &&
      isDateStyle(styleIndex, styles)
    ) {
      resolvedValue = formatExcelSerialDate(numeric, is1904);
      resolvedType = 'date';
    } else {
      resolvedValue = trimmed;
      resolvedType = Number.isFinite(numeric) ? 'number' : 'string';
    }
  }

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

function isSpreadsheetErrorLiteral(value: string): boolean {
  return /^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|GETTING_DATA|SPILL!|CALC!)$/i.test(
    value.trim(),
  );
}

function normalizeCellDisplayText(value: string): string | null {
  const normalized = value.replace(/\r\n?/g, '\n').trim();
  return normalized.length > 0 ? normalized : null;
}

function extractTextRuns(xmlFragment: string): string {
  const withoutPhonetic = xmlFragment.replace(
    /<(?:[a-z0-9_]+:)?rPh\b[^>]*>[\s\S]*?<\/(?:[a-z0-9_]+:)?rPh>/gi,
    '',
  );
  const parts: string[] = [];
  const tRegex = /<(?:[a-z0-9_]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_]+:)?t>/gi;
  let match: RegExpExecArray | null;
  while ((match = tRegex.exec(withoutPhonetic)) !== null) {
    parts.push(decodeOoxmlEscapes(decodeXmlText(match[1] ?? '')));
  }
  return parts.join('');
}

function parseXmlAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrText)) !== null) {
    const name = match[1]!;
    const rawValue = match[2] ?? match[3] ?? '';
    attrs[name] = decodeXmlText(rawValue);
  }
  return attrs;
}

function decodeXmlText(text: string): string {
  if (!text.includes('&')) {
    return text;
  }
  return text.replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,
    (full, entity: string) => {
      switch (entity) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default: {
          if (entity.startsWith('#x') || entity.startsWith('#X')) {
            const code = Number.parseInt(entity.slice(2), 16);
            return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
              ? String.fromCodePoint(code)
              : full;
          }
          if (entity.startsWith('#')) {
            const code = Number.parseInt(entity.slice(1), 10);
            return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
              ? String.fromCodePoint(code)
              : full;
          }
          return full;
        }
      }
    },
  );
}

function decodeOoxmlEscapes(text: string): string {
  if (!text.includes('_x')) {
    return text;
  }
  return text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => {
    const code = Number.parseInt(hex, 16);
    return String.fromCharCode(code);
  });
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
  const adjustedDays = !is1904 && wholeDays < 60 ? wholeDays + 1 : wholeDays;
  const totalSeconds = Math.round(fractionalDay * 86_400);
  const date = new Date(epochMs + adjustedDays * 86_400_000 + totalSeconds * 1000);

  if (Number.isNaN(date.getTime())) {
    return String(serial);
  }

  const iso = date.toISOString();
  return totalSeconds === 0 ? iso.slice(0, 10) : iso.slice(0, 19) + 'Z';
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

function computeCrc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}
