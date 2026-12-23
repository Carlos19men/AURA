import type {
  XlsxExtractionErrorCode,
  XlsxSheetState,
} from '../xlsx-extraction.types.js';

/** In-memory representation of a validated XLSX ZIP archive. */
export interface ZipArchive {
  entries: Map<string, Buffer>;
  entriesLower: Map<string, string>;
}

/** Worksheet metadata extracted from `xl/workbook.xml`. */
export interface WorkbookSheetDescriptor {
  name: string;
  sheetId: string;
  relId: string;
  state: XlsxSheetState;
  sheetIndex: number;
}

/** Parsed OOXML relationship entry from a `.rels` part. */
export interface ParsedRelationship {
  id: string;
  type: string;
  target: string;
  targetMode: string | null;
}

/** Parsed style number-format mappings from `xl/styles.xml`. */
export interface StylesInfo {
  cellXfNumFmtIds: number[];
  customNumFmts: Map<number, string>;
}

/** Internal error carrying a stable XLSX extraction error code. */
export class InternalXlsxParseError extends Error {
  readonly code: XlsxExtractionErrorCode;

  constructor(code: XlsxExtractionErrorCode, message: string) {
    super(message);
    this.name = 'InternalXlsxParseError';
    this.code = code;
  }
}
