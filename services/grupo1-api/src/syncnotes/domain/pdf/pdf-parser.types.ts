import type { PdfExtractionErrorCode } from '../pdf-extraction.types.js';

/** Indirect PDF object reference (object and generation numbers). */
export interface PdfObjectRef {
  objNum: number;
  genNum: number;
}

/** Parsed indirect PDF object with optional dictionary and stream bytes. */
export interface ParsedPdfObject {
  key: string;
  objNum: number;
  genNum: number;
  body: string;
  dict: string | null;
  stream: Buffer | null;
}

/** Extracted line of text with layout metadata from a PDF content stream. */
export interface RawTextLine {
  text: string;
  fontSize: number;
  isBold: boolean;
  gapBefore: number;
  newParagraphBefore: boolean;
}

/** Parsed text lines and image presence flag for a single PDF page. */
export interface ParsedPageContent {
  lines: RawTextLine[];
  hasImageContent: boolean;
}

/** Page node paired with its inherited `/Resources` dictionary. */
export interface PdfPageNode {
  obj: ParsedPdfObject;
  inheritedResources: string | null;
}

/** Structural parse output used to extract page content and metadata. */
export interface PdfStructureResult {
  objects: Map<string, ParsedPdfObject>;
  pageNodes: PdfPageNode[];
  infoTitle: string | null;
}

/** Item allowed inside a PDF array token (`TJ` operand). */
export type StreamArrayItem =
  | { type: 'string'; value: string }
  | { type: 'number'; value: number };

/** Token produced by the PDF content stream tokenizer. */
export type StreamToken =
  | { type: 'string'; value: string }
  | { type: 'array'; items: StreamArrayItem[] }
  | { type: 'name'; value: string }
  | { type: 'number'; value: number }
  | { type: 'operator'; value: string };

/** Internal error carrying a stable {@link PdfExtractionErrorCode}. */
export class InternalPdfParseError extends Error {
  readonly code: PdfExtractionErrorCode;

  constructor(code: PdfExtractionErrorCode, message: string) {
    super(message);
    this.name = 'InternalPdfParseError';
    this.code = code;
  }
}
