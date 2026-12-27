import type {
  PdfExtractionErrorCode,
  PdfExtractionWarningCode,
} from '../pdf-extraction.types.js';

/** Environment variable names controlling PDF parser limits. */
export const PdfParserEnvVar = {
  MAX_PDF_PAGES: 'SYNCNOTES_MAX_PDF_PAGES',
  MIN_PDF_TEXT_CHARS: 'SYNCNOTES_MIN_PDF_TEXT_CHARS',
} as const;

/** Numeric limits and heuristic thresholds used by the PDF parser. */
export const PdfParserLimits = {
  HEADER_SLICE_LENGTH: 32,
  TAIL_SLICE_LENGTH: 1024,
  DEFAULT_FONT_SIZE: 12,
  MIN_Y_DELTA: 0.1,
  TJ_SPACE_THRESHOLD: -120,
  BODY_FONT_ROUND_FACTOR: 10,
  HEADING_FONT_RATIO: 1.2,
  MAX_HEADING_LENGTH: 180,
  MAX_BOLD_HEADING_LENGTH: 120,
  PARAGRAPH_GAP_RATIO: 1.85,
  UTF16_BOM_FIRST: 0xfe,
  UTF16_BOM_SECOND: 0xff,
  BYTE_MASK: 0xff,
  OPEN_PAREN_BYTE: 0x28,
  CLOSE_PAREN_BYTE: 0x29,
  ESC_LF_BYTE: 0x0a,
  ESC_CR_BYTE: 0x0d,
  ESC_TAB_BYTE: 0x09,
  ESC_BS_BYTE: 0x08,
  ESC_FF_BYTE: 0x0c,
} as const;

/** Machine-readable error codes emitted by the PDF parser. */
export const PdfParserErrorCode = {
  PDF_CORRUPT: 'PDF_CORRUPT',
  PDF_ENCRYPTED: 'PDF_ENCRYPTED',
  PDF_PAGE_LIMIT_EXCEEDED: 'PDF_PAGE_LIMIT_EXCEEDED',
  PDF_OCR_REQUIRED: 'PDF_OCR_REQUIRED',
  PDF_NO_TEXT_CONTENT: 'PDF_NO_TEXT_CONTENT',
  PDF_INSUFFICIENT_CONTENT: 'PDF_INSUFFICIENT_CONTENT',
  PDF_DOCUMENT_UNAVAILABLE: 'PDF_DOCUMENT_UNAVAILABLE',
  PDF_EXTRACTION_FAILED: 'PDF_EXTRACTION_FAILED',
} as const satisfies Record<PdfExtractionErrorCode, PdfExtractionErrorCode>;

/** Machine-readable warning codes emitted by the PDF parser. */
export const PdfParserWarningCode = {
  PDF_PAGES_WITHOUT_TEXT: 'PDF_PAGES_WITHOUT_TEXT',
  PDF_PAGE_IMAGE_ONLY: 'PDF_PAGE_IMAGE_ONLY',
} as const satisfies Record<
  PdfExtractionWarningCode,
  PdfExtractionWarningCode
>;

/** Per-page warning identifiers attached to extracted PDF pages. */
export const PdfPageWarning = {
  PAGE_IMAGE_ONLY: 'PAGE_IMAGE_ONLY',
  PAGE_WITHOUT_TEXT: 'PAGE_WITHOUT_TEXT',
} as const;

/** Extraction status values returned by the PDF parser. */
export const PdfResultStatus = {
  EXTRACTED: 'extracted',
  INSUFFICIENT_CONTENT: 'insufficient_content',
  FAILED: 'failed',
} as const;

/** Block kind literals emitted by the PDF layout grouper. */
export const PdfBlockKindValue = {
  HEADING: 'heading',
  PARAGRAPH: 'paragraph',
} as const;

/** Block type and format identifiers attached to extracted PDF blocks. */
export const PdfBlockMeta = {
  BLOCK_TYPE_TEXT: 'TEXT',
  FORMAT_PDF: 'pdf',
} as const;

/** Metadata string values indicating OCR is required. */
export const PdfOcrStatusValue = {
  REQUIRED: 'required',
  PENDING: 'pending',
  EXTRACTION_MODE_OCR: 'ocr',
} as const;

/** PDF structural keywords and dictionary keys used during parsing. */
export const PdfKeyword = {
  STREAM: 'stream',
  ENDSTREAM: 'endstream',
  ENDOBJ: 'endobj',
  EOF: '%%EOF',
  EI: 'EI',
  BI: 'BI',
} as const;

/** Supported PDF stream filter names. */
export const PdfFilterName = {
  FLATE_DECODE: 'FlateDecode',
  FLATE_SHORT: 'Fl',
  ASCII_HEX_DECODE: 'ASCIIHexDecode',
  ASCII_HEX_SHORT: 'AHx',
} as const;

/** Common PDF dictionary keys and object type names. */
export const PdfDictKey = {
  ROOT: 'Root',
  INFO: 'Info',
  PAGES: 'Pages',
  PAGE: 'Page',
  KIDS: 'Kids',
  RESOURCES: 'Resources',
  CONTENTS: 'Contents',
  XOBJECT: 'XObject',
  FONT: 'Font',
  TITLE: 'Title',
  TYPE: 'Type',
  ENCRYPT: 'Encrypt',
  XREF: 'XRef',
  CATALOG: 'Catalog',
  FILTER: 'Filter',
  LENGTH: 'Length',
} as const;

/** Content stream operator tokens interpreted during text extraction. */
export const PdfOperator = {
  BI: 'BI',
  DO: 'Do',
  BT: 'BT',
  ET: 'ET',
  TF: 'Tf',
  TD_LOWER: 'Td',
  TD_UPPER: 'TD',
  TM: 'Tm',
  T_STAR: 'T*',
  TJ_LOWER: 'Tj',
  TJ_UPPER: 'TJ',
  SINGLE_QUOTE: "'",
  DOUBLE_QUOTE: '"',
} as const;

/** Default human-readable error messages emitted by the PDF parser. */
export const PdfParserErrorMessage = {
  OCR_DECLARED:
    'PDF is marked as requiring OCR; automated OCR is not enabled and no text was invented',
  OCR_IMAGE_ONLY:
    'PDF contains image-only pages without extractable digital text; OCR or manual review is required',
  NO_TEXT_CONTENT:
    'PDF contains no extractable text on any page and requires manual review',
  OCR_INSUFFICIENT_WITH_IMAGES:
    'PDF contains image content with insufficient extractable digital text; OCR or manual review is required',
  UNEXPECTED_ERROR: 'Unexpected error during PDF extraction',
  EMPTY_CONTENT: 'PDF content is empty',
  INVALID_HEADER: 'Invalid PDF header: missing %PDF- signature',
  MISSING_EOF: 'Truncated or corrupt PDF: missing %%EOF marker',
  NO_INDIRECT_OBJECTS: 'PDF contains no valid indirect objects',
  ENCRYPTED_UNSUPPORTED:
    'Encrypted or password-protected PDF documents are not supported',
  MISSING_CATALOG: 'PDF is missing a valid document catalog',
  MISSING_PAGE_TREE: 'PDF is missing a valid page tree',
  EMPTY_PAGE_TREE: 'PDF page tree contains no valid pages',
  MALFORMED_STREAM_HEADER: 'Malformed PDF stream header',
  TRUNCATED_STREAM: 'Truncated PDF stream exceeds file length',
  UNTERMINATED_STREAM: 'Unterminated PDF stream: missing endstream',
  UNTERMINATED_OBJECT_AFTER_STREAM:
    'Unterminated PDF object after stream: missing endobj',
  UNTERMINATED_OBJECT: 'Unterminated PDF indirect object: missing endobj',
  CYCLIC_PAGE_TREE: 'Cyclic page tree detected in PDF',
  MISSING_NODE_DICT: 'Page tree node is missing a dictionary',
  MISSING_KIDS_ARRAY: 'PDF Pages node is missing a valid /Kids array',
  UNEXPECTED_PAGE_TREE_NODE:
    'Unexpected node type encountered while traversing PDF page tree',
  INVALID_CONTENTS_ENTRY: 'Invalid /Contents entry in PDF page dictionary',
  CORRUPT_ASCII_HEX: 'Corrupt ASCIIHexDecode stream',
} as const;

/** Message builders for dynamic PDF parser errors and warnings. */
export const PdfParserMessageBuilder = {
  insufficientChars: (extracted: number, minRequired: number): string =>
    `Extracted PDF text (${extracted} characters) is below the minimum threshold of ${minRequired} characters and requires review`,
  pagesWithoutText: (pages: number[]): string =>
    `No extractable text found on page(s): ${pages.join(', ')}`,
  imageOnlyPages: (pages: number[]): string =>
    `Image-only page(s) without digital text skipped without OCR: ${pages.join(', ')}`,
  pageLimitExceeded: (pageCount: number, maxPages: number): string =>
    `PDF page count (${pageCount}) exceeds the maximum allowed limit of ${maxPages}`,
  missingPageTreeObject: (key: string): string =>
    `Referenced PDF page tree object ${key} does not exist`,
  missingPageDict: (pageNumber: number): string =>
    `Page ${pageNumber} is missing a page dictionary`,
  missingContentStream: (key: string, pageNumber: number): string =>
    `Missing or invalid content stream ${key} on page ${pageNumber}`,
  corruptFlateStream: (pageNumber: number): string =>
    `Corrupt FlateDecode stream on page ${pageNumber}`,
  unsupportedStreamFilter: (filter: string, pageNumber: number): string =>
    `Unsupported PDF stream filter /${filter} on page ${pageNumber}`,
} as const;

/** High-byte mapping table for PDFDocEncoding (0x80–0xA0). */
export const PDF_DOC_ENCODING_HIGH: Record<number, string> = {
  0x80: '\u2022',
  0x81: '\u2020',
  0x82: '\u2021',
  0x83: '\u2026',
  0x84: '\u2014',
  0x85: '\u2013',
  0x86: '\u0192',
  0x87: '\u2044',
  0x88: '\u2039',
  0x89: '\u203a',
  0x8a: '\u2212',
  0x8b: '\u2030',
  0x8c: '\u201e',
  0x8d: '\u201c',
  0x8e: '\u201d',
  0x8f: '\u2018',
  0x90: '\u2019',
  0x91: '\u201a',
  0x92: '\u2122',
  0x93: '\ufb01',
  0x94: '\ufb02',
  0x95: '\u0141',
  0x96: '\u0152',
  0x97: '\u0160',
  0x98: '\u0178',
  0x99: '\u017d',
  0x9a: '\u0131',
  0x9b: '\u0142',
  0x9c: '\u0153',
  0x9d: '\u0161',
  0x9e: '\u017e',
  0xa0: '\u20ac',
};
