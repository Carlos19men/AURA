import type {
  XlsxExtractionErrorCode,
  XlsxExtractionWarningCode,
} from '../xlsx-extraction.types.js';

/** Default upper bound for total uncompressed XLSX bytes during extraction. */
export const DEFAULT_MAX_XLSX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;

/** Environment variable names controlling XLSX parser limits. */
export const XlsxParserEnvVar = {
  MAX_XLSX_SHEETS: 'SYNCNOTES_MAX_XLSX_SHEETS',
  MAX_XLSX_UNCOMPRESSED_BYTES: 'SYNCNOTES_MAX_XLSX_UNCOMPRESSED_BYTES',
} as const;

/** Numeric limits, ZIP signatures, and byte constants used by the XLSX parser. */
export const XlsxParserLimits = {
  MAX_ZIP_ENTRIES: 4096,
  ZIP_MIN_EOCD_LENGTH: 22,
  ZIP_MAX_EOCD_SEARCH: 65557,
  ZIP_CD_HEADER_LENGTH: 46,
  ZIP_LOCAL_HEADER_LENGTH: 30,
  ZIP_EOCD_SIGNATURE: 0x06054b50,
  ZIP_CD_SIGNATURE: 0x02014b50,
  ZIP_LOCAL_SIGNATURE: 0x04034b50,
  ZIP64_SENTINEL_16: 0xffff,
  ZIP64_SENTINEL_32: 0xffffffff,
  ZIP_ENCRYPTED_FLAG: 0x1,
  ZIP_COMPRESSION_STORED: 0,
  ZIP_COMPRESSION_DEFLATE: 8,
  ALPHABET_SIZE: 26,
  ASCII_A: 65,
  ASCII_Z: 90,
  ASCII_BEFORE_A: 64,
  MAX_CODE_POINT: 0x10ffff,
  EXCEL_1900_LEAP_BUG_DAY: 60,
  SECONDS_PER_DAY: 86_400,
  MS_PER_DAY: 86_400_000,
  MS_PER_SECOND: 1000,
  CRC32_POLYNOMIAL: 0xedb88320,
  CRC32_INIT: 0xffffffff,
  CRC32_TABLE_SIZE: 256,
  CRC32_BITS_PER_BYTE: 8,
  BYTE_MASK: 0xff,
} as const;

/** OLE2 Compound File Binary magic header used to detect legacy `.xls` or encrypted files. */
export const OLE2_MAGIC = Buffer.from([
  0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1,
]);

/** UTF-16LE marker for encrypted OOXML package info stream. */
export const ENCRYPTION_INFO_UTF16LE = Buffer.from('EncryptionInfo', 'utf16le');

/** UTF-16LE marker for encrypted OOXML package payload stream. */
export const ENCRYPTED_PACKAGE_UTF16LE = Buffer.from(
  'EncryptedPackage',
  'utf16le',
);

/** Built-in Excel number format IDs representing dates or times. */
export const BUILTIN_DATE_NUM_FMT_IDS = new Set<number>([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47,
]);

/** Archive path patterns that indicate disallowed macro or ActiveX parts. */
export const MACRO_PATH_PATTERNS = [
  /(?:^|\/)vbaproject\.bin$/i,
  /(?:^|\/)vbadata\.xml$/i,
  /(?:^|\/)vbaprojectsignature\.bin$/i,
  /(?:^|\/)macrosheets\//i,
  /(?:^|\/)dialogsheets\//i,
  /(?:^|\/)activex\//i,
];

/** Content-Type patterns that indicate disallowed macro or ActiveX parts. */
export const MACRO_CONTENT_TYPE_PATTERNS = [
  /macroenabled/i,
  /vbaproject/i,
  /macrosheet/i,
  /activex/i,
];

/** Relationship type patterns that indicate disallowed macro or ActiveX parts. */
export const MACRO_REL_TYPE_PATTERNS = [
  /vbaproject/i,
  /macrosheet/i,
  /dialogsheet/i,
  /activex/i,
];

/** Pattern matching potentially unsafe or external Excel formula functions. */
export const UNSAFE_FORMULA_FUNCTION_PATTERN =
  /\b(?:WEBSERVICE|HYPERLINK|CALL|REGISTER\.ID|EXEC|RTD|SQL\.REQUEST|IMPORTXML|IMPORTDATA|IMPORTHTML|IMPORTFEED|IMPORTRANGE|FILTERXML)\s*\(/i;

/** Pattern matching DDE-style command execution formulas. */
export const UNSAFE_FORMULA_DDE_PATTERN =
  /^[=+\-@]\s*(?:cmd|powershell|mshta|wscript|cscript|dde)\b|['"]?\s*\|\s*['"]/i;

/** Default OOXML archive part paths. */
export const XlsxPartPath = {
  CONTENT_TYPES: '[Content_Types].xml',
  ROOT_RELS: '_rels/.rels',
  WORKBOOK: 'xl/workbook.xml',
  SHARED_STRINGS: 'xl/sharedStrings.xml',
  STYLES: 'xl/styles.xml',
  CORE_PROPS: 'docProps/core.xml',
} as const;

/** Machine-readable error codes emitted by the XLSX parser. */
export const XlsxParserErrorCode = {
  XLSX_CORRUPT: 'XLSX_CORRUPT',
  XLSX_LEGACY_XLS_NOT_SUPPORTED: 'XLSX_LEGACY_XLS_NOT_SUPPORTED',
  XLSX_ENCRYPTED: 'XLSX_ENCRYPTED',
  XLSX_MACROS_NOT_ALLOWED: 'XLSX_MACROS_NOT_ALLOWED',
  XLSX_SHEET_LIMIT_EXCEEDED: 'XLSX_SHEET_LIMIT_EXCEEDED',
  XLSX_NO_CONTENT: 'XLSX_NO_CONTENT',
  XLSX_DOCUMENT_UNAVAILABLE: 'XLSX_DOCUMENT_UNAVAILABLE',
  XLSX_EXTRACTION_FAILED: 'XLSX_EXTRACTION_FAILED',
} as const satisfies Record<XlsxExtractionErrorCode, XlsxExtractionErrorCode>;

/** Machine-readable warning codes emitted by the XLSX parser. */
export const XlsxParserWarningCode = {
  XLSX_EMPTY_SHEETS: 'XLSX_EMPTY_SHEETS',
  XLSX_FORMULA_WITHOUT_CACHED_VALUE: 'XLSX_FORMULA_WITHOUT_CACHED_VALUE',
  XLSX_UNSAFE_FORMULA_FLAGGED: 'XLSX_UNSAFE_FORMULA_FLAGGED',
  XLSX_FORMULA_ERROR_VALUE: 'XLSX_FORMULA_ERROR_VALUE',
} as const satisfies Record<
  XlsxExtractionWarningCode,
  XlsxExtractionWarningCode
>;

/** Per-sheet warning identifiers attached to extracted worksheets. */
export const XlsxSheetWarning = {
  SHEET_EMPTY: 'SHEET_EMPTY',
} as const;

/** Extraction status values returned by the XLSX parser. */
export const XlsxResultStatus = {
  EXTRACTED: 'extracted',
  INSUFFICIENT_CONTENT: 'insufficient_content',
  FAILED: 'failed',
} as const;

/** Block type, kind, and format identifiers emitted by the XLSX parser. */
export const XlsxBlockMeta = {
  FORMAT_XLSX: 'xlsx',
  BLOCK_TYPE_TABLE: 'TABLE',
  BLOCK_TYPE_FORMULA: 'FORMULA',
  KIND_TABLE_ROW: 'table_row',
  KIND_FORMULA_CELL: 'formula_cell',
} as const;

/** Default human-readable error messages emitted by the XLSX parser. */
export const XlsxParserErrorMessage = {
  NO_CONTENT:
    'Workbook contains no populated cells across any worksheet; no placeholder content was invented',
  UNEXPECTED_ERROR: 'Unexpected error during XLSX extraction',
  METADATA_CORRUPTED: 'Declared metadata indicates the workbook is corrupted',
  ENCRYPTED_UNSUPPORTED:
    'Encrypted or password-protected XLSX workbooks are not supported',
  MACROS_NOT_ALLOWED: 'Workbooks containing macros are not allowed',
  EMPTY_CONTENT: 'XLSX content is empty',
  LEGACY_XLS_UNSUPPORTED:
    'Legacy .xls binary workbooks are not supported; only .xlsx OpenXML workbooks are allowed',
  TRUNCATED_ARCHIVE: 'Invalid or truncated XLSX archive',
  MISSING_EOCD:
    'Invalid XLSX archive: missing ZIP end of central directory',
  ZIP64_UNSUPPORTED: 'Multi-disk or ZIP64 archives are not supported',
  NO_ZIP_ENTRIES: 'XLSX archive contains no entries',
  CORRUPT_CD_BOUNDS: 'Corrupt XLSX central directory bounds',
  TRUNCATED_CD_ENTRY: 'Truncated XLSX central directory entry',
  INVALID_CD_SIGNATURE: 'Invalid XLSX central directory entry signature',
  ENCRYPTED_ZIP_ENTRY: 'Encrypted XLSX ZIP entries are not supported',
  CD_ENTRY_OUT_OF_BOUNDS:
    'Central directory entry extends beyond central directory',
  INVALID_ZIP_ENTRY_NAME: 'Invalid ZIP entry name in XLSX archive',
  INVALID_CONTENT_TYPES: 'Invalid [Content_Types].xml in XLSX archive',
  MACRO_CONTENT_TYPES: 'Macro-enabled workbook content types are not allowed',
  MACRO_RELATIONSHIPS:
    'Workbook contains disallowed macro or ActiveX relationships',
  EXTERNAL_WORKBOOK_TARGET:
    'External workbook relationship target is not allowed',
  EMPTY_REL_TARGET: 'Empty relationship target in XLSX archive',
  REL_ESCAPES_ROOT: 'Relationship target escapes XLSX archive root',
  INVALID_WORKBOOK_XML: 'Invalid xl/workbook.xml structure',
  MISSING_SHEET_ATTRS:
    'Worksheet entry in workbook.xml is missing name or relationship id',
  NO_WORKSHEETS: 'Workbook contains no worksheets',
  INVALID_SHARED_STRINGS: 'Invalid xl/sharedStrings.xml structure',
} as const;

/** Message builders for dynamic XLSX parser errors and warnings. */
export const XlsxParserMessageBuilder = {
  missingWorksheetRel: (relId: string, sheetName: string): string =>
    `Worksheet relationship "${relId}" for sheet "${sheetName}" was not found`,
  externalWorksheetTarget: (sheetName: string): string =>
    `External worksheet target for sheet "${sheetName}" is not allowed`,
  emptySheetsWarning: (sheets: string[]): string =>
    `Empty sheet(s) without populated cells skipped without inventing content: ${sheets.join(', ')}`,
  formulasWithoutCachedValueWarning: (cells: string[]): string =>
    `Formula cell(s) have no stored cached value and were not recalculated: ${cells.join(', ')}`,
  unsafeFormulaWarning: (cells: string[]): string =>
    `Potentially unsafe or external formula(s) were kept inert and never executed: ${cells.join(', ')}`,
  formulaErrorWarning: (cells: string[]): string =>
    `Formula cell(s) contain stored spreadsheet error values preserved without recalculation: ${cells.join(', ')}`,
  invalidColumnRef: (letters: string): string =>
    `Invalid column reference "${letters}" in worksheet`,
  entryCountExceeded: (count: number): string =>
    `XLSX archive entry count (${count}) exceeds safety limit`,
  uncompressedSizeExceeded: (limit: number): string =>
    `XLSX uncompressed content exceeds safety limit of ${limit} bytes`,
  truncatedLocalHeader: (name: string): string =>
    `Truncated local header for entry "${name}"`,
  invalidLocalHeaderSig: (name: string): string =>
    `Invalid local header signature for entry "${name}"`,
  truncatedCompressedData: (name: string): string =>
    `Truncated compressed data for entry "${name}"`,
  storedSizeMismatch: (name: string): string =>
    `Stored entry size mismatch for "${name}"`,
  decompressFailed: (name: string): string =>
    `Failed to decompress XLSX entry "${name}"`,
  decompressedSizeMismatch: (name: string): string =>
    `Decompressed size mismatch for "${name}"`,
  unsupportedCompression: (method: number, name: string): string =>
    `Unsupported ZIP compression method ${method} in "${name}"`,
  crc32Mismatch: (name: string): string =>
    `CRC-32 checksum mismatch for XLSX entry "${name}"`,
  unsafeZipPath: (rawName: string): string =>
    `Unsafe path traversal entry "${rawName}" in XLSX archive`,
  missingRequiredPart: (path: string): string =>
    `Required OOXML part "${path}" is missing from XLSX archive`,
  disallowedXmlDtd: (path: string): string =>
    `Disallowed XML DTD or entity declaration detected in "${path}"`,
  macroArchiveEntry: (entryName: string): string =>
    `Macro-enabled component "${entryName}" is not allowed in SyncNotes workbooks`,
  sheetLimitExceeded: (sheetCount: number, maxSheets: number): string =>
    `Workbook sheet count (${sheetCount}) exceeds the maximum allowed limit of ${maxSheets}`,
  malformedWorksheetXml: (sheetName: string): string =>
    `Malformed worksheet XML for sheet "${sheetName}"`,
  missingSheetData: (sheetName: string): string =>
    `Missing or unclosed sheetData in worksheet "${sheetName}"`,
  invalidCellAddress: (address: string, sheetName: string): string =>
    `Invalid cell address "${address}" in sheet "${sheetName}"`,
  invalidSharedStringIndex: (
    rawValue: string,
    sheetName: string,
    address: string,
  ): string =>
    `Invalid shared string index "${rawValue}" at ${sheetName}!${address}`,
} as const;
