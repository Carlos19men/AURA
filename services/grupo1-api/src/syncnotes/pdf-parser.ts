import { inflateSync } from 'node:zlib';
import { DEFAULT_MAX_PDF_PAGES } from './import-validation.js';
import {
  DEFAULT_MIN_PDF_TEXT_CHARS,
  ExtractedPdfBlock,
  ExtractedPdfPage,
  PdfBlockKind,
  PdfExtractionErrorCode,
  PdfExtractionOptions,
  PdfExtractionWarning,
  RawPdfExtractionResult,
} from './pdf-extraction.types.js';

interface PdfObjectRef {
  objNum: number;
  genNum: number;
}

interface ParsedPdfObject {
  key: string;
  objNum: number;
  genNum: number;
  body: string;
  dict: string | null;
  stream: Buffer | null;
}

interface RawTextLine {
  text: string;
  fontSize: number;
  isBold: boolean;
  gapBefore: number;
  newParagraphBefore: boolean;
}

interface ParsedPageContent {
  lines: RawTextLine[];
  hasImageContent: boolean;
}

const PDF_DOC_ENCODING_HIGH: Record<number, string> = {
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

class InternalPdfParseError extends Error {
  readonly code: PdfExtractionErrorCode;

  constructor(code: PdfExtractionErrorCode, message: string) {
    super(message);
    this.name = 'InternalPdfParseError';
    this.code = code;
  }
}

export function getMaxPdfPages(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override > 0
  ) {
    return override;
  }
  return parsePositiveIntEnv('SYNCNOTES_MAX_PDF_PAGES', DEFAULT_MAX_PDF_PAGES);
}

export function getMinPdfTextChars(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override > 0
  ) {
    return override;
  }
  return parsePositiveIntEnv(
    'SYNCNOTES_MIN_PDF_TEXT_CHARS',
    DEFAULT_MIN_PDF_TEXT_CHARS,
  );
}

export function isDeclaredOcrMarked(
  metadata?: Record<string, unknown> | null,
  requiresOcrFlag?: boolean,
): boolean {
  if (requiresOcrFlag === true) {
    return true;
  }
  if (!metadata || typeof metadata !== 'object') {
    return false;
  }

  if (
    metadata.requiresOcr === true ||
    metadata.ocrRequired === true ||
    metadata.scanned === true ||
    metadata.isScanned === true
  ) {
    return true;
  }

  const ocrStatus =
    typeof metadata.ocrStatus === 'string'
      ? metadata.ocrStatus.trim().toLowerCase()
      : undefined;
  if (ocrStatus === 'required' || ocrStatus === 'pending') {
    return true;
  }

  const extractionMode =
    typeof metadata.extractionMode === 'string'
      ? metadata.extractionMode.trim().toLowerCase()
      : undefined;
  return extractionMode === 'ocr';
}

export function extractPdfContent(
  input: Buffer | Uint8Array,
  options: PdfExtractionOptions = {},
): RawPdfExtractionResult {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const documentId = options.documentId ?? null;
  const fallbackTitle = options.fallbackTitle?.trim() || null;
  const maxPages = getMaxPdfPages(options.maxPages);
  const minExtractableChars = getMinPdfTextChars(options.minExtractableChars);
  const declaredOcrMarked = isDeclaredOcrMarked(
    options.declaredMetadata,
    options.requiresOcr,
  );

  try {
    const parsed = parsePdfStructure(buffer, maxPages);
    const title = parsed.infoTitle ?? fallbackTitle;

    if (declaredOcrMarked) {
      const ocrPages: ExtractedPdfPage[] = parsed.pageNodes.map((_, index) => ({
        pageNumber: index + 1,
        hasText: false,
        hasImageContent: true,
        text: '',
        blocks: [],
        warning: 'PAGE_IMAGE_ONLY',
      }));

      return {
        status: 'insufficient_content',
        title,
        pageCount: parsed.pageNodes.length,
        pages: ocrPages,
        blocks: [],
        pagesWithoutText: ocrPages.map((p) => p.pageNumber),
        extractedCharCount: 0,
        ocrMarked: true,
        ocrRequired: true,
        requiresReview: true,
        warnings: [],
        error: {
          code: 'PDF_OCR_REQUIRED',
          message:
            'PDF is marked as requiring OCR; automated OCR is not enabled and no text was invented',
        },
      };
    }

    const parsedPages: ParsedPageContent[] = parsed.pageNodes.map(
      (pageNode, index) =>
        extractPageContent(
          pageNode.obj,
          pageNode.inheritedResources,
          parsed.objects,
          index + 1,
        ),
    );

    const bodyFontSize = detectBodyFontSize(parsedPages);
    const pageCount = parsedPages.length;
    const allBlocks: ExtractedPdfBlock[] = [];
    const pages: ExtractedPdfPage[] = [];
    const pagesWithoutText: number[] = [];
    const imageOnlyPages: number[] = [];

    let currentHeading: string | null = null;
    let ordinal = 0;

    for (let i = 0; i < parsedPages.length; i += 1) {
      const pageNumber = i + 1;
      const parsedPage = parsedPages[i]!;
      const grouped = groupLinesIntoBlocks(parsedPage.lines, bodyFontSize);

      if (grouped.length === 0) {
        pagesWithoutText.push(pageNumber);
        if (parsedPage.hasImageContent) {
          imageOnlyPages.push(pageNumber);
        }
        pages.push({
          pageNumber,
          hasText: false,
          hasImageContent: parsedPage.hasImageContent,
          text: '',
          blocks: [],
          warning: parsedPage.hasImageContent
            ? 'PAGE_IMAGE_ONLY'
            : 'PAGE_WITHOUT_TEXT',
        });
        continue;
      }

      const pageBlocks: ExtractedPdfBlock[] = [];
      for (let blockIdx = 0; blockIdx < grouped.length; blockIdx += 1) {
        const entry = grouped[blockIdx]!;
        if (entry.kind === 'heading') {
          currentHeading = entry.text;
        }
        const blockIndexOnPage = blockIdx + 1;
        const block: ExtractedPdfBlock = {
          ordinal,
          blockType: 'TEXT',
          kind: entry.kind,
          text: entry.text,
          page: pageNumber,
          sourceLocator: {
            format: 'pdf',
            page: pageNumber,
            pageCount,
            blockIndexOnPage,
            localizer: `page:${pageNumber}#block:${blockIndexOnPage}`,
            locator: `page ${pageNumber}, block ${blockIndexOnPage}`,
            kind: entry.kind,
            heading: currentHeading,
            documentId,
          },
        };
        ordinal += 1;
        pageBlocks.push(block);
        allBlocks.push(block);
      }

      pages.push({
        pageNumber,
        hasText: true,
        hasImageContent: parsedPage.hasImageContent,
        text: pageBlocks.map((b) => b.text).join('\n\n'),
        blocks: pageBlocks,
        warning: null,
      });
    }

    const firstHeading =
      allBlocks.find((b) => b.kind === 'heading')?.text ?? null;
    const resolvedTitle = parsed.infoTitle ?? firstHeading ?? fallbackTitle;
    const extractedCharCount = countMeaningfulChars(
      allBlocks.map((b) => b.text).join(' '),
    );
    const hasAnyImageContent = parsedPages.some((p) => p.hasImageContent);

    if (allBlocks.length === 0) {
      if (hasAnyImageContent) {
        return {
          status: 'insufficient_content',
          title: resolvedTitle,
          pageCount,
          pages,
          blocks: [],
          pagesWithoutText,
          extractedCharCount: 0,
          ocrMarked: true,
          ocrRequired: true,
          requiresReview: true,
          warnings: [],
          error: {
            code: 'PDF_OCR_REQUIRED',
            message:
              'PDF contains image-only pages without extractable digital text; OCR or manual review is required',
          },
        };
      }

      return {
        status: 'insufficient_content',
        title: resolvedTitle,
        pageCount,
        pages,
        blocks: [],
        pagesWithoutText,
        extractedCharCount: 0,
        ocrMarked: false,
        ocrRequired: false,
        requiresReview: true,
        warnings: [],
        error: {
          code: 'PDF_NO_TEXT_CONTENT',
          message:
            'PDF contains no extractable text on any page and requires manual review',
        },
      };
    }

    if (extractedCharCount < minExtractableChars) {
      const ocrRequired = hasAnyImageContent;
      return {
        status: 'insufficient_content',
        title: resolvedTitle,
        pageCount,
        pages: pages.map((p) => ({ ...p, blocks: [] })),
        blocks: [],
        pagesWithoutText,
        extractedCharCount,
        ocrMarked: ocrRequired,
        ocrRequired,
        requiresReview: true,
        warnings: [],
        error: ocrRequired
          ? {
              code: 'PDF_OCR_REQUIRED',
              message:
                'PDF contains image content with insufficient extractable digital text; OCR or manual review is required',
            }
          : {
              code: 'PDF_INSUFFICIENT_CONTENT',
              message: `Extracted PDF text (${extractedCharCount} characters) is below the minimum threshold of ${minExtractableChars} characters and requires review`,
            },
      };
    }

    const warnings: PdfExtractionWarning[] = [];
    if (pagesWithoutText.length > 0) {
      warnings.push({
        code: 'PDF_PAGES_WITHOUT_TEXT',
        message: `No extractable text found on page(s): ${pagesWithoutText.join(', ')}`,
        pages: pagesWithoutText,
      });
    }
    if (imageOnlyPages.length > 0) {
      warnings.push({
        code: 'PDF_PAGE_IMAGE_ONLY',
        message: `Image-only page(s) without digital text skipped without OCR: ${imageOnlyPages.join(', ')}`,
        pages: imageOnlyPages,
      });
    }

    return {
      status: 'extracted',
      title: resolvedTitle,
      pageCount,
      pages,
      blocks: allBlocks,
      pagesWithoutText,
      extractedCharCount,
      ocrMarked: false,
      ocrRequired: false,
      requiresReview: warnings.length > 0,
      warnings,
      error: null,
    };
  } catch (error) {
    if (error instanceof InternalPdfParseError) {
      return {
        status: 'failed',
        title: fallbackTitle,
        pageCount: 0,
        pages: [],
        blocks: [],
        pagesWithoutText: [],
        extractedCharCount: 0,
        ocrMarked: declaredOcrMarked,
        ocrRequired: false,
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
        : 'Unexpected error during PDF extraction';
    return {
      status: 'failed',
      title: fallbackTitle,
      pageCount: 0,
      pages: [],
      blocks: [],
      pagesWithoutText: [],
      extractedCharCount: 0,
      ocrMarked: declaredOcrMarked,
      ocrRequired: false,
      requiresReview: false,
      warnings: [],
      error: {
        code: 'PDF_EXTRACTION_FAILED',
        message,
      },
    };
  }
}

function parsePdfStructure(
  buffer: Buffer,
  maxPages: number,
): {
  objects: Map<string, ParsedPdfObject>;
  pageNodes: Array<{ obj: ParsedPdfObject; inheritedResources: string | null }>;
  infoTitle: string | null;
} {
  if (buffer.length === 0) {
    throw new InternalPdfParseError(
      'PDF_CORRUPT',
      'PDF content is empty',
    );
  }

  const raw = buffer.toString('latin1');
  const headerSlice = raw.slice(0, 32);
  if (!/^[\s\0]*%PDF-\d+\.\d+/.test(headerSlice)) {
    throw new InternalPdfParseError(
      'PDF_CORRUPT',
      'Invalid PDF header: missing %PDF- signature',
    );
  }

  const tailSlice = raw.slice(Math.max(0, raw.length - 1024));
  if (!tailSlice.includes('%%EOF')) {
    throw new InternalPdfParseError(
      'PDF_CORRUPT',
      'Truncated or corrupt PDF: missing %%EOF marker',
    );
  }

  const objects = parseIndirectObjects(raw, buffer);
  if (objects.size === 0) {
    throw new InternalPdfParseError(
      'PDF_CORRUPT',
      'PDF contains no valid indirect objects',
    );
  }

  const trailerDicts = extractTrailerDictionaries(raw);
  for (const dict of trailerDicts) {
    if (hasEncryptEntry(dict)) {
      throw new InternalPdfParseError(
        'PDF_ENCRYPTED',
        'Encrypted or password-protected PDF documents are not supported',
      );
    }
  }
  for (const obj of objects.values()) {
    if (
      obj.dict &&
      (hasType(obj.dict, 'Encrypt') ||
        (hasType(obj.dict, 'XRef') && hasEncryptEntry(obj.dict)))
    ) {
      throw new InternalPdfParseError(
        'PDF_ENCRYPTED',
        'Encrypted or password-protected PDF documents are not supported',
      );
    }
  }

  const rootRef = resolveRootRef(trailerDicts, objects);
  const catalogObj = rootRef
    ? objects.get(refKey(rootRef))
    : findFirstObjectByType(objects, 'Catalog');
  if (!catalogObj || !catalogObj.dict) {
    throw new InternalPdfParseError(
      'PDF_CORRUPT',
      'PDF is missing a valid document catalog',
    );
  }

  const pagesRef = extractRefFromDict(catalogObj.dict, 'Pages');
  const pagesRoot = pagesRef
    ? objects.get(refKey(pagesRef))
    : findFirstObjectByType(objects, 'Pages');
  if (!pagesRoot || !pagesRoot.dict) {
    throw new InternalPdfParseError(
      'PDF_CORRUPT',
      'PDF is missing a valid page tree',
    );
  }

  const pageNodes: Array<{
    obj: ParsedPdfObject;
    inheritedResources: string | null;
  }> = [];
  collectPages(pagesRoot, null, objects, new Set<string>(), pageNodes);

  if (pageNodes.length === 0) {
    throw new InternalPdfParseError(
      'PDF_CORRUPT',
      'PDF page tree contains no valid pages',
    );
  }

  if (pageNodes.length > maxPages) {
    throw new InternalPdfParseError(
      'PDF_PAGE_LIMIT_EXCEEDED',
      `PDF page count (${pageNodes.length}) exceeds the maximum allowed limit of ${maxPages}`,
    );
  }

  const infoRef = resolveInfoRef(trailerDicts, objects);
  let infoTitle: string | null = null;
  if (infoRef) {
    const infoObj = objects.get(refKey(infoRef));
    if (infoObj?.dict) {
      infoTitle = extractStringFieldFromDict(infoObj.dict, 'Title');
    }
  }

  return { objects, pageNodes, infoTitle };
}

function parseIndirectObjects(
  raw: string,
  buffer: Buffer,
): Map<string, ParsedPdfObject> {
  const objects = new Map<string, ParsedPdfObject>();
  const objRegex = /(?:^|[\r\n\s])(\d+)\s+(\d+)\s+obj(?=[\s<[/(\r\n])/g;
  let searchFrom = 0;

  while (searchFrom < raw.length) {
    objRegex.lastIndex = searchFrom;
    const match = objRegex.exec(raw);
    if (!match) {
      break;
    }

    const objNum = Number(match[1]);
    const genNum = Number(match[2]);
    const contentStart = match.index + match[0].length;
    const parsed = readSingleObject(raw, buffer, contentStart);

    const key = `${objNum} ${genNum}`;
    objects.set(key, {
      key,
      objNum,
      genNum,
      body: parsed.body,
      dict: parsed.dict,
      stream: parsed.stream,
    });

    searchFrom = parsed.nextIndex;
  }

  return objects;
}

function readSingleObject(
  raw: string,
  buffer: Buffer,
  startIndex: number,
): {
  body: string;
  dict: string | null;
  stream: Buffer | null;
  nextIndex: number;
} {
  let i = startIndex;
  let dictDepth = 0;
  let firstDictStart = -1;
  let firstDictEnd = -1;

  while (i < raw.length) {
    const ch = raw[i]!;

    if (ch === '%') {
      i = skipComment(raw, i);
      continue;
    }

    if (ch === '(') {
      i = skipLiteralString(raw, i);
      continue;
    }

    if (ch === '<') {
      if (raw[i + 1] === '<') {
        if (dictDepth === 0 && firstDictStart === -1) {
          firstDictStart = i;
        }
        dictDepth += 1;
        i += 2;
        continue;
      }
      i = skipHexString(raw, i);
      continue;
    }

    if (ch === '>' && raw[i + 1] === '>') {
      if (dictDepth > 0) {
        dictDepth -= 1;
        if (dictDepth === 0 && firstDictStart !== -1 && firstDictEnd === -1) {
          firstDictEnd = i + 2;
        }
      }
      i += 2;
      continue;
    }

    if (dictDepth === 0) {
      if (isKeywordAt(raw, i, 'stream')) {
        const dict =
          firstDictStart !== -1 && firstDictEnd !== -1
            ? raw.slice(firstDictStart, firstDictEnd)
            : null;
        let streamStart = i + 'stream'.length;
        if (raw[streamStart] === '\r' && raw[streamStart + 1] === '\n') {
          streamStart += 2;
        } else if (raw[streamStart] === '\n') {
          streamStart += 1;
        } else if (raw[streamStart] === '\r') {
          streamStart += 1;
        } else {
          throw new InternalPdfParseError(
            'PDF_CORRUPT',
            'Malformed PDF stream header',
          );
        }

        const directLength = dict ? extractDirectLength(dict) : null;
        let streamEnd = -1;
        let afterEndStream = -1;

        if (directLength !== null) {
          const candidateEnd = streamStart + directLength;
          if (candidateEnd > raw.length) {
            throw new InternalPdfParseError(
              'PDF_CORRUPT',
              'Truncated PDF stream exceeds file length',
            );
          }
          let probe = candidateEnd;
          while (
            probe < raw.length &&
            (raw[probe] === '\r' || raw[probe] === '\n' || raw[probe] === ' ')
          ) {
            probe += 1;
          }
          if (raw.startsWith('endstream', probe)) {
            streamEnd = candidateEnd;
            afterEndStream = probe + 'endstream'.length;
          }
        }

        if (streamEnd === -1) {
          const endStreamIdx = raw.indexOf('endstream', streamStart);
          if (endStreamIdx === -1) {
            throw new InternalPdfParseError(
              'PDF_CORRUPT',
              'Unterminated PDF stream: missing endstream',
            );
          }
          streamEnd = endStreamIdx;
          if (
            streamEnd >= streamStart + 2 &&
            raw[streamEnd - 2] === '\r' &&
            raw[streamEnd - 1] === '\n'
          ) {
            streamEnd -= 2;
          } else if (
            streamEnd >= streamStart + 1 &&
            (raw[streamEnd - 1] === '\n' || raw[streamEnd - 1] === '\r')
          ) {
            streamEnd -= 1;
          }
          afterEndStream = endStreamIdx + 'endstream'.length;
        }

        const endObjIdx = findNextKeyword(raw, afterEndStream, 'endobj');
        if (endObjIdx === -1) {
          throw new InternalPdfParseError(
            'PDF_CORRUPT',
            'Unterminated PDF object after stream: missing endobj',
          );
        }

        return {
          body: raw.slice(startIndex, i).trim(),
          dict,
          stream: buffer.subarray(streamStart, streamEnd),
          nextIndex: endObjIdx + 'endobj'.length,
        };
      }

      if (isKeywordAt(raw, i, 'endobj')) {
        const dict =
          firstDictStart !== -1 && firstDictEnd !== -1
            ? raw.slice(firstDictStart, firstDictEnd)
            : null;
        return {
          body: raw.slice(startIndex, i).trim(),
          dict,
          stream: null,
          nextIndex: i + 'endobj'.length,
        };
      }
    }

    i += 1;
  }

  throw new InternalPdfParseError(
    'PDF_CORRUPT',
    'Unterminated PDF indirect object: missing endobj',
  );
}

function extractTrailerDictionaries(raw: string): string[] {
  const dicts: string[] = [];
  const regex = /(?:^|[\r\n\s])trailer(?=[\s<])/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const start = raw.indexOf('<<', match.index + match[0].length);
    if (start === -1) {
      continue;
    }
    const end = findMatchingDictEnd(raw, start);
    if (end !== -1) {
      dicts.push(raw.slice(start, end));
    }
  }
  return dicts;
}

function resolveRootRef(
  trailerDicts: string[],
  objects: Map<string, ParsedPdfObject>,
): PdfObjectRef | null {
  for (let i = trailerDicts.length - 1; i >= 0; i -= 1) {
    const ref = extractRefFromDict(trailerDicts[i]!, 'Root');
    if (ref) {
      return ref;
    }
  }
  for (const obj of objects.values()) {
    if (obj.dict && hasType(obj.dict, 'XRef')) {
      const ref = extractRefFromDict(obj.dict, 'Root');
      if (ref) {
        return ref;
      }
    }
  }
  return null;
}

function resolveInfoRef(
  trailerDicts: string[],
  objects: Map<string, ParsedPdfObject>,
): PdfObjectRef | null {
  for (let i = trailerDicts.length - 1; i >= 0; i -= 1) {
    const ref = extractRefFromDict(trailerDicts[i]!, 'Info');
    if (ref) {
      return ref;
    }
  }
  for (const obj of objects.values()) {
    if (obj.dict && hasType(obj.dict, 'XRef')) {
      const ref = extractRefFromDict(obj.dict, 'Info');
      if (ref) {
        return ref;
      }
    }
  }
  return null;
}

function collectPages(
  node: ParsedPdfObject,
  inheritedResources: string | null,
  objects: Map<string, ParsedPdfObject>,
  visited: Set<string>,
  result: Array<{ obj: ParsedPdfObject; inheritedResources: string | null }>,
): void {
  if (visited.has(node.key)) {
    throw new InternalPdfParseError(
      'PDF_CORRUPT',
      'Cyclic page tree detected in PDF',
    );
  }
  visited.add(node.key);

  if (!node.dict) {
    throw new InternalPdfParseError(
      'PDF_CORRUPT',
      'Page tree node is missing a dictionary',
    );
  }

  const nodeResources =
    resolveDictionaryEntry(node.dict, 'Resources', objects) ??
    inheritedResources;

  if (hasType(node.dict, 'Page')) {
    result.push({ obj: node, inheritedResources: nodeResources });
    return;
  }

  if (hasType(node.dict, 'Pages')) {
    const kidsRefs = extractRefArrayFromDict(node.dict, 'Kids');
    if (!kidsRefs) {
      throw new InternalPdfParseError(
        'PDF_CORRUPT',
        'PDF Pages node is missing a valid /Kids array',
      );
    }
    for (const ref of kidsRefs) {
      const child = objects.get(refKey(ref));
      if (!child) {
        throw new InternalPdfParseError(
          'PDF_CORRUPT',
          `Referenced PDF page tree object ${refKey(ref)} does not exist`,
        );
      }
      collectPages(child, nodeResources, objects, visited, result);
    }
    return;
  }

  throw new InternalPdfParseError(
    'PDF_CORRUPT',
    'Unexpected node type encountered while traversing PDF page tree',
  );
}

function extractPageContent(
  pageObj: ParsedPdfObject,
  resourcesDict: string | null,
  objects: Map<string, ParsedPdfObject>,
  pageNumber: number,
): ParsedPageContent {
  if (!pageObj.dict) {
    throw new InternalPdfParseError(
      'PDF_CORRUPT',
      `Page ${pageNumber} is missing a page dictionary`,
    );
  }

  const imageXObjects = collectImageXObjects(resourcesDict, objects);
  const ownResources = resolveDictionaryEntry(
    pageObj.dict,
    'Resources',
    objects,
  );
  const ownImageXObjects = collectImageXObjects(ownResources, objects);
  const boldFonts = collectBoldFonts(resourcesDict, objects);
  const contentRefs = extractContentRefs(pageObj.dict, objects);

  const lines: RawTextLine[] = [];

  if (contentRefs.length === 0) {
    return { lines, hasImageContent: ownImageXObjects.size > 0 };
  }

  const decodedParts: string[] = [];
  for (const ref of contentRefs) {
    const contentObj = objects.get(refKey(ref));
    if (!contentObj || !contentObj.stream) {
      throw new InternalPdfParseError(
        'PDF_CORRUPT',
        `Missing or invalid content stream ${refKey(ref)} on page ${pageNumber}`,
      );
    }
    decodedParts.push(decodeContentStream(contentObj, pageNumber));
  }

  const combinedStream = decodedParts.join('\n');
  const parsedStream = parseContentStream(
    combinedStream,
    imageXObjects,
    boldFonts,
  );
  lines.push(...parsedStream.lines);

  return { lines, hasImageContent: parsedStream.hasImageContent };
}

function collectImageXObjects(
  resourcesDict: string | null,
  objects: Map<string, ParsedPdfObject>,
): Set<string> {
  const result = new Set<string>();
  if (!resourcesDict) {
    return result;
  }

  const xObjectDict = resolveDictionaryEntry(resourcesDict, 'XObject', objects);
  if (!xObjectDict) {
    return result;
  }

  const refRegex = /\/([A-Za-z0-9_.-]+)\s+(\d+)\s+(\d+)\s+R\b/g;
  let match: RegExpExecArray | null;
  while ((match = refRegex.exec(xObjectDict)) !== null) {
    const name = match[1]!;
    const target = objects.get(`${match[2]} ${match[3]}`);
    if (target?.dict && /\/Subtype\s*\/Image\b/.test(target.dict)) {
      result.add(name);
    }
  }
  return result;
}

function collectBoldFonts(
  resourcesDict: string | null,
  objects: Map<string, ParsedPdfObject>,
): Set<string> {
  const result = new Set<string>();
  if (!resourcesDict) {
    return result;
  }

  const fontDict = resolveDictionaryEntry(resourcesDict, 'Font', objects);
  if (!fontDict) {
    return result;
  }

  const refRegex = /\/([A-Za-z0-9_.-]+)\s+(\d+)\s+(\d+)\s+R\b/g;
  let match: RegExpExecArray | null;
  while ((match = refRegex.exec(fontDict)) !== null) {
    const name = match[1]!;
    const target = objects.get(`${match[2]} ${match[3]}`);
    if (target?.dict && /\/BaseFont\s*\/[^\s/>]*Bold/i.test(target.dict)) {
      result.add(name);
    }
  }
  return result;
}

function extractContentRefs(
  pageDict: string,
  objects: Map<string, ParsedPdfObject>,
): PdfObjectRef[] {
  const value = extractDictValueRaw(pageDict, 'Contents');
  if (!value) {
    return [];
  }

  const trimmed = value.trim();
  if (trimmed.startsWith('[')) {
    const refs: PdfObjectRef[] = [];
    const regex = /(\d+)\s+(\d+)\s+R\b/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(trimmed)) !== null) {
      refs.push({ objNum: Number(match[1]), genNum: Number(match[2]) });
    }
    return refs;
  }

  const singleRef = /^(\d+)\s+(\d+)\s+R\b/.exec(trimmed);
  if (singleRef) {
    const ref = { objNum: Number(singleRef[1]), genNum: Number(singleRef[2]) };
    const target = objects.get(refKey(ref));
    if (target && !target.stream && target.body.startsWith('[')) {
      const refs: PdfObjectRef[] = [];
      const regex = /(\d+)\s+(\d+)\s+R\b/g;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(target.body)) !== null) {
        refs.push({ objNum: Number(match[1]), genNum: Number(match[2]) });
      }
      return refs;
    }
    return [ref];
  }

  throw new InternalPdfParseError(
    'PDF_CORRUPT',
    'Invalid /Contents entry in PDF page dictionary',
  );
}

function decodeContentStream(
  obj: ParsedPdfObject,
  pageNumber: number,
): string {
  const stream = obj.stream!;
  const filters = obj.dict ? extractFilterNames(obj.dict) : [];

  let current = stream;
  for (const filter of filters) {
    if (filter === 'FlateDecode' || filter === 'Fl') {
      try {
        current = inflateSync(current);
      } catch {
        throw new InternalPdfParseError(
          'PDF_CORRUPT',
          `Corrupt FlateDecode stream on page ${pageNumber}`,
        );
      }
    } else if (filter === 'ASCIIHexDecode' || filter === 'AHx') {
      current = decodeAsciiHex(current);
    } else {
      throw new InternalPdfParseError(
        'PDF_EXTRACTION_FAILED',
        `Unsupported PDF stream filter /${filter} on page ${pageNumber}`,
      );
    }
  }

  return current.toString('latin1');
}

function decodeAsciiHex(input: Buffer): Buffer {
  const text = input.toString('latin1');
  const eodIndex = text.indexOf('>');
  const body = (eodIndex === -1 ? text : text.slice(0, eodIndex)).replace(
    /\s+/g,
    '',
  );
  if (!/^[0-9a-fA-F]*$/.test(body)) {
    throw new InternalPdfParseError(
      'PDF_CORRUPT',
      'Corrupt ASCIIHexDecode stream',
    );
  }
  const padded = body.length % 2 === 1 ? `${body}0` : body;
  return Buffer.from(padded, 'hex');
}

type StreamToken =
  | { type: 'string'; value: string }
  | { type: 'array'; items: Array<{ type: 'string'; value: string } | { type: 'number'; value: number }> }
  | { type: 'name'; value: string }
  | { type: 'number'; value: number }
  | { type: 'operator'; value: string };

function parseContentStream(
  stream: string,
  imageXObjects: Set<string>,
  boldFonts: Set<string>,
): ParsedPageContent {
  const tokens = tokenizeContentStream(stream);
  const lines: RawTextLine[] = [];
  let hasImageContent = false;

  let operands: StreamToken[] = [];
  let inTextObject = false;
  let currentFontName = '';
  let currentFontSize = 12;
  let currentY: number | null = null;
  let activeLine: RawTextLine | null = null;
  let pendingNewParagraph = false;

  const flushLine = () => {
    if (activeLine) {
      const normalized = normalizeInlineWhitespace(activeLine.text);
      if (normalized.length > 0) {
        lines.push({
          ...activeLine,
          text: normalized,
        });
      }
      activeLine = null;
    }
  };

  const ensureLine = (gapBefore = 0) => {
    if (!activeLine) {
      activeLine = {
        text: '',
        fontSize: currentFontSize,
        isBold: boldFonts.has(currentFontName),
        gapBefore,
        newParagraphBefore: pendingNewParagraph,
      };
      pendingNewParagraph = false;
    }
  };

  const startNewLine = (gapBefore: number) => {
    flushLine();
    activeLine = {
      text: '',
      fontSize: currentFontSize,
      isBold: boldFonts.has(currentFontName),
      gapBefore,
      newParagraphBefore: pendingNewParagraph,
    };
    pendingNewParagraph = false;
  };

  for (const token of tokens) {
    if (token.type !== 'operator') {
      operands.push(token);
      continue;
    }

    const op = token.value;
    if (op === 'BI') {
      hasImageContent = true;
      operands = [];
      continue;
    }

    if (op === 'Do') {
      const nameToken = operands[operands.length - 1];
      if (nameToken?.type === 'name' && imageXObjects.has(nameToken.value)) {
        hasImageContent = true;
      }
      operands = [];
      continue;
    }

    if (op === 'BT') {
      inTextObject = true;
      currentY = null;
      operands = [];
      continue;
    }

    if (op === 'ET') {
      flushLine();
      inTextObject = false;
      currentY = null;
      pendingNewParagraph = true;
      operands = [];
      continue;
    }

    if (inTextObject) {
      if (op === 'Tf' && operands.length >= 2) {
        const fontToken = operands[operands.length - 2];
        const sizeToken = operands[operands.length - 1];
        if (fontToken?.type === 'name') {
          currentFontName = fontToken.value;
        }
        if (sizeToken?.type === 'number' && sizeToken.value > 0) {
          currentFontSize = sizeToken.value;
        }
      } else if ((op === 'Td' || op === 'TD') && operands.length >= 2) {
        const tyToken = operands[operands.length - 1];
        const ty = tyToken?.type === 'number' ? tyToken.value : 0;
        if (Math.abs(ty) > 0.1) {
          startNewLine(Math.abs(ty));
        }
        if (currentY !== null) {
          currentY += ty;
        }
      } else if (op === 'Tm' && operands.length >= 6) {
        const fToken = operands[operands.length - 1];
        const y = fToken?.type === 'number' ? fToken.value : 0;
        if (currentY !== null && Math.abs(y - currentY) > 0.1) {
          startNewLine(Math.abs(y - currentY));
        }
        currentY = y;
      } else if (op === 'T*') {
        startNewLine(currentFontSize || 12);
      } else if (op === 'Tj' && operands.length >= 1) {
        const textToken = operands[operands.length - 1];
        if (textToken?.type === 'string') {
          ensureLine();
          activeLine!.text += textToken.value;
        }
      } else if (op === 'TJ' && operands.length >= 1) {
        const arrToken = operands[operands.length - 1];
        if (arrToken?.type === 'array') {
          ensureLine();
          for (const item of arrToken.items) {
            if (item.type === 'string') {
              activeLine!.text += item.value;
            } else if (
              item.type === 'number' &&
              item.value <= -120 &&
              activeLine!.text.length > 0 &&
              !activeLine!.text.endsWith(' ')
            ) {
              activeLine!.text += ' ';
            }
          }
        }
      } else if (op === "'" && operands.length >= 1) {
        const textToken = operands[operands.length - 1];
        startNewLine(currentFontSize || 12);
        if (textToken?.type === 'string') {
          activeLine!.text += textToken.value;
        }
      } else if (op === '"' && operands.length >= 3) {
        const textToken = operands[operands.length - 1];
        startNewLine(currentFontSize || 12);
        if (textToken?.type === 'string') {
          activeLine!.text += textToken.value;
        }
      }
    }

    operands = [];
  }

  flushLine();
  return { lines, hasImageContent };
}

function tokenizeContentStream(stream: string): StreamToken[] {
  const tokens: StreamToken[] = [];
  let i = 0;

  while (i < stream.length) {
    const ch = stream[i]!;

    if (isWhitespace(ch)) {
      i += 1;
      continue;
    }

    if (ch === '%') {
      i = skipComment(stream, i);
      continue;
    }

    if (ch === '(') {
      const parsed = readLiteralString(stream, i);
      tokens.push({ type: 'string', value: parsed.value });
      i = parsed.nextIndex;
      continue;
    }

    if (ch === '<') {
      if (stream[i + 1] === '<') {
        const end = findMatchingDictEnd(stream, i);
        i = end === -1 ? stream.length : end;
        continue;
      }
      const parsed = readHexString(stream, i);
      tokens.push({ type: 'string', value: parsed.value });
      i = parsed.nextIndex;
      continue;
    }

    if (ch === '[') {
      const parsed = readArrayToken(stream, i);
      tokens.push({ type: 'array', items: parsed.items });
      i = parsed.nextIndex;
      continue;
    }

    if (ch === '/') {
      const start = i + 1;
      let end = start;
      while (end < stream.length && !isDelimiterOrWhitespace(stream[end]!)) {
        end += 1;
      }
      tokens.push({ type: 'name', value: stream.slice(start, end) });
      i = end;
      continue;
    }

    if (ch === "'" || ch === '"') {
      tokens.push({ type: 'operator', value: ch });
      i += 1;
      continue;
    }

    const start = i;
    while (i < stream.length && !isDelimiterOrWhitespace(stream[i]!)) {
      i += 1;
    }
    const word = stream.slice(start, i);
    if (word === 'BI') {
      tokens.push({ type: 'operator', value: 'BI' });
      const eiIdx = findInlineImageEnd(stream, i);
      i = eiIdx === -1 ? stream.length : eiIdx;
      continue;
    }

    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ type: 'number', value: Number(word) });
    } else if (word.length > 0) {
      tokens.push({ type: 'operator', value: word });
    }
  }

  return tokens;
}

function readArrayToken(
  stream: string,
  startIndex: number,
): {
  items: Array<
    { type: 'string'; value: string } | { type: 'number'; value: number }
  >;
  nextIndex: number;
} {
  const items: Array<
    { type: 'string'; value: string } | { type: 'number'; value: number }
  > = [];
  let i = startIndex + 1;

  while (i < stream.length) {
    const ch = stream[i]!;
    if (isWhitespace(ch)) {
      i += 1;
      continue;
    }
    if (ch === ']') {
      return { items, nextIndex: i + 1 };
    }
    if (ch === '(') {
      const parsed = readLiteralString(stream, i);
      items.push({ type: 'string', value: parsed.value });
      i = parsed.nextIndex;
      continue;
    }
    if (ch === '<' && stream[i + 1] !== '<') {
      const parsed = readHexString(stream, i);
      items.push({ type: 'string', value: parsed.value });
      i = parsed.nextIndex;
      continue;
    }

    const start = i;
    while (i < stream.length && !isDelimiterOrWhitespace(stream[i]!)) {
      i += 1;
    }
    const word = stream.slice(start, i);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      items.push({ type: 'number', value: Number(word) });
    } else if (i === start) {
      i += 1;
    }
  }

  return { items, nextIndex: stream.length };
}

function readLiteralString(
  raw: string,
  startIndex: number,
): { value: string; nextIndex: number } {
  const bytes: number[] = [];
  let depth = 1;
  let i = startIndex + 1;

  while (i < raw.length && depth > 0) {
    const ch = raw[i]!;
    if (ch === '\\') {
      const next = raw[i + 1];
      if (next === undefined) {
        i += 1;
        break;
      }
      if (next === 'n') {
        bytes.push(0x0a);
        i += 2;
      } else if (next === 'r') {
        bytes.push(0x0d);
        i += 2;
      } else if (next === 't') {
        bytes.push(0x09);
        i += 2;
      } else if (next === 'b') {
        bytes.push(0x08);
        i += 2;
      } else if (next === 'f') {
        bytes.push(0x0c);
        i += 2;
      } else if (next === '(' || next === ')' || next === '\\') {
        bytes.push(next.charCodeAt(0));
        i += 2;
      } else if (next === '\r') {
        i += raw[i + 2] === '\n' ? 3 : 2;
      } else if (next === '\n') {
        i += 2;
      } else if (next >= '0' && next <= '7') {
        let oct = next;
        let advance = 2;
        if (
          raw[i + 2] !== undefined &&
          raw[i + 2]! >= '0' &&
          raw[i + 2]! <= '7'
        ) {
          oct += raw[i + 2]!;
          advance += 1;
          if (
            raw[i + 3] !== undefined &&
            raw[i + 3]! >= '0' &&
            raw[i + 3]! <= '7'
          ) {
            oct += raw[i + 3]!;
            advance += 1;
          }
        }
        bytes.push(parseInt(oct, 8) & 0xff);
        i += advance;
      } else {
        bytes.push(next.charCodeAt(0) & 0xff);
        i += 2;
      }
      continue;
    }

    if (ch === '(') {
      depth += 1;
      bytes.push(0x28);
      i += 1;
      continue;
    }
    if (ch === ')') {
      depth -= 1;
      if (depth > 0) {
        bytes.push(0x29);
      }
      i += 1;
      continue;
    }

    bytes.push(ch.charCodeAt(0) & 0xff);
    i += 1;
  }

  return {
    value: decodePdfBytesToString(Buffer.from(bytes)),
    nextIndex: i,
  };
}

function readHexString(
  raw: string,
  startIndex: number,
): { value: string; nextIndex: number } {
  const end = raw.indexOf('>', startIndex + 1);
  if (end === -1) {
    return { value: '', nextIndex: raw.length };
  }
  const hex = raw.slice(startIndex + 1, end).replace(/\s+/g, '');
  if (!/^[0-9a-fA-F]*$/.test(hex)) {
    return { value: '', nextIndex: end + 1 };
  }
  const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
  return {
    value: decodePdfBytesToString(Buffer.from(padded, 'hex')),
    nextIndex: end + 1,
  };
}

function decodePdfBytesToString(bytes: Buffer): string {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const codeUnits: number[] = [];
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      codeUnits.push((bytes[i]! << 8) | bytes[i + 1]!);
    }
    return String.fromCharCode(...codeUnits);
  }

  let result = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i]!;
    result += PDF_DOC_ENCODING_HIGH[byte] ?? String.fromCharCode(byte);
  }
  return result;
}

function detectBodyFontSize(pages: ParsedPageContent[]): number {
  const histogram = new Map<number, number>();
  for (const page of pages) {
    for (const line of page.lines) {
      const rounded = Math.round(line.fontSize * 10) / 10;
      histogram.set(rounded, (histogram.get(rounded) ?? 0) + line.text.length);
    }
  }

  let bestSize = 12;
  let bestWeight = -1;
  for (const [size, weight] of histogram.entries()) {
    if (weight > bestWeight) {
      bestWeight = weight;
      bestSize = size;
    }
  }
  return bestSize;
}

function groupLinesIntoBlocks(
  lines: RawTextLine[],
  bodyFontSize: number,
): Array<{ kind: PdfBlockKind; text: string }> {
  const blocks: Array<{ kind: PdfBlockKind; text: string }> = [];
  let currentParagraphLines: string[] = [];

  const flushParagraph = () => {
    if (currentParagraphLines.length > 0) {
      const joined = normalizeInlineWhitespace(currentParagraphLines.join(' '));
      if (joined.length > 0) {
        blocks.push({ kind: 'paragraph', text: joined });
      }
      currentParagraphLines = [];
    }
  };

  for (const line of lines) {
    const text = normalizeInlineWhitespace(line.text);
    if (text.length === 0) {
      continue;
    }

    const isHeading = isHeadingLine(line, text, bodyFontSize);
    if (isHeading) {
      flushParagraph();
      blocks.push({ kind: 'heading', text });
      continue;
    }

    if (
      currentParagraphLines.length > 0 &&
      (line.newParagraphBefore || line.gapBefore > bodyFontSize * 1.85)
    ) {
      flushParagraph();
    }

    currentParagraphLines.push(text);
  }

  flushParagraph();
  return blocks;
}

function isHeadingLine(
  line: RawTextLine,
  text: string,
  bodyFontSize: number,
): boolean {
  if (text.length > 180) {
    return false;
  }
  if (line.fontSize >= bodyFontSize * 1.2) {
    return true;
  }
  if (line.isBold && text.length <= 120 && !/[.;:]$/.test(text)) {
    return true;
  }
  return false;
}

function resolveDictionaryEntry(
  dict: string,
  key: string,
  objects: Map<string, ParsedPdfObject>,
): string | null {
  const rawValue = extractDictValueRaw(dict, key);
  if (!rawValue) {
    return null;
  }
  const trimmed = rawValue.trim();
  if (trimmed.startsWith('<<')) {
    return trimmed;
  }
  const refMatch = /^(\d+)\s+(\d+)\s+R\b/.exec(trimmed);
  if (!refMatch) {
    return null;
  }
  const target = objects.get(`${refMatch[1]} ${refMatch[2]}`);
  return target?.dict ?? null;
}

function extractDictValueRaw(dict: string, key: string): string | null {
  const innerStart = dict.startsWith('<<') ? 2 : 0;
  const innerEnd = dict.endsWith('>>') ? dict.length - 2 : dict.length;
  let i = innerStart;

  while (i < innerEnd) {
    while (i < innerEnd && isWhitespace(dict[i]!)) {
      i += 1;
    }
    if (i >= innerEnd) {
      break;
    }
    if (dict[i] === '%') {
      i = skipComment(dict, i);
      continue;
    }
    if (dict[i] !== '/') {
      i += 1;
      continue;
    }

    const nameStart = i + 1;
    let nameEnd = nameStart;
    while (nameEnd < innerEnd && !isDelimiterOrWhitespace(dict[nameEnd]!)) {
      nameEnd += 1;
    }
    const foundKey = dict.slice(nameStart, nameEnd);
    i = nameEnd;

    while (i < innerEnd && isWhitespace(dict[i]!)) {
      i += 1;
    }
    const parsedVal = readPdfValueExpression(dict, i, innerEnd);
    if (!parsedVal) {
      break;
    }
    if (foundKey === key) {
      return parsedVal.value;
    }
    i = parsedVal.nextIndex;
  }

  return null;
}

function readPdfValueExpression(
  source: string,
  startIndex: number,
  limit: number,
): { value: string; nextIndex: number } | null {
  if (startIndex >= limit) {
    return null;
  }
  const ch = source[startIndex]!;

  if (ch === '<' && source[startIndex + 1] === '<') {
    const end = findMatchingDictEnd(source, startIndex);
    return end === -1
      ? null
      : { value: source.slice(startIndex, end), nextIndex: end };
  }
  if (ch === '<') {
    const end = source.indexOf('>', startIndex + 1);
    return end === -1
      ? null
      : { value: source.slice(startIndex, end + 1), nextIndex: end + 1 };
  }
  if (ch === '(') {
    const end = skipLiteralString(source, startIndex);
    return { value: source.slice(startIndex, end), nextIndex: end };
  }
  if (ch === '[') {
    let i = startIndex + 1;
    let depth = 1;
    while (i < limit && depth > 0) {
      if (source[i] === '(') {
        i = skipLiteralString(source, i);
        continue;
      }
      if (source[i] === '[') {
        depth += 1;
      } else if (source[i] === ']') {
        depth -= 1;
      }
      i += 1;
    }
    return { value: source.slice(startIndex, i), nextIndex: i };
  }

  const slice = source.slice(startIndex, limit);
  const refMatch = /^(\d+\s+\d+\s+R)\b/.exec(slice);
  if (refMatch) {
    const value = refMatch[1]!;
    return { value, nextIndex: startIndex + value.length };
  }

  let end = startIndex;
  if (ch === '/') {
    end += 1;
  }
  while (end < limit && !isDelimiterOrWhitespace(source[end]!)) {
    end += 1;
  }
  return { value: source.slice(startIndex, end), nextIndex: end };
}

function extractRefFromDict(dict: string, key: string): PdfObjectRef | null {
  const val = extractDictValueRaw(dict, key);
  if (!val) {
    return null;
  }
  const match = /^(\d+)\s+(\d+)\s+R\b/.exec(val.trim());
  if (!match) {
    return null;
  }
  return { objNum: Number(match[1]), genNum: Number(match[2]) };
}

function extractRefArrayFromDict(
  dict: string,
  key: string,
): PdfObjectRef[] | null {
  const val = extractDictValueRaw(dict, key);
  if (!val || !val.trim().startsWith('[')) {
    return null;
  }
  const refs: PdfObjectRef[] = [];
  const regex = /(\d+)\s+(\d+)\s+R\b/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(val)) !== null) {
    refs.push({ objNum: Number(match[1]), genNum: Number(match[2]) });
  }
  return refs;
}

function extractFilterNames(dict: string): string[] {
  const val = extractDictValueRaw(dict, 'Filter');
  if (!val) {
    return [];
  }
  const names: string[] = [];
  const regex = /\/([A-Za-z0-9_.-]+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(val)) !== null) {
    names.push(match[1]!);
  }
  return names;
}

function extractDirectLength(dict: string): number | null {
  const val = extractDictValueRaw(dict, 'Length');
  if (!val) {
    return null;
  }
  const trimmed = val.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function extractStringFieldFromDict(dict: string, key: string): string | null {
  const rawVal = extractDictValueRaw(dict, key);
  if (!rawVal) {
    return null;
  }
  const trimmed = rawVal.trim();
  if (trimmed.startsWith('(')) {
    const decoded = normalizeInlineWhitespace(
      readLiteralString(trimmed, 0).value,
    );
    return decoded.length > 0 ? decoded : null;
  }
  if (trimmed.startsWith('<') && !trimmed.startsWith('<<')) {
    const decoded = normalizeInlineWhitespace(readHexString(trimmed, 0).value);
    return decoded.length > 0 ? decoded : null;
  }
  return null;
}

function hasType(dict: string, expectedType: string): boolean {
  const val = extractDictValueRaw(dict, 'Type');
  return val?.trim() === `/${expectedType}`;
}

function hasEncryptEntry(dict: string): boolean {
  return extractDictValueRaw(dict, 'Encrypt') !== null;
}

function findFirstObjectByType(
  objects: Map<string, ParsedPdfObject>,
  expectedType: string,
): ParsedPdfObject | undefined {
  for (const obj of objects.values()) {
    if (obj.dict && hasType(obj.dict, expectedType)) {
      return obj;
    }
  }
  return undefined;
}

function findMatchingDictEnd(raw: string, startIndex: number): number {
  let i = startIndex;
  let depth = 0;
  while (i < raw.length) {
    if (raw[i] === '(') {
      i = skipLiteralString(raw, i);
      continue;
    }
    if (raw[i] === '<' && raw[i + 1] === '<') {
      depth += 1;
      i += 2;
      continue;
    }
    if (raw[i] === '>' && raw[i + 1] === '>') {
      depth -= 1;
      i += 2;
      if (depth === 0) {
        return i;
      }
      continue;
    }
    i += 1;
  }
  return -1;
}

function skipComment(raw: string, startIndex: number): number {
  let i = startIndex + 1;
  while (i < raw.length && raw[i] !== '\n' && raw[i] !== '\r') {
    i += 1;
  }
  return i;
}

function skipLiteralString(raw: string, startIndex: number): number {
  let i = startIndex + 1;
  let depth = 1;
  while (i < raw.length && depth > 0) {
    if (raw[i] === '\\') {
      i += 2;
      continue;
    }
    if (raw[i] === '(') {
      depth += 1;
    } else if (raw[i] === ')') {
      depth -= 1;
    }
    i += 1;
  }
  return i;
}

function skipHexString(raw: string, startIndex: number): number {
  const end = raw.indexOf('>', startIndex + 1);
  return end === -1 ? raw.length : end + 1;
}

function isKeywordAt(raw: string, index: number, keyword: string): boolean {
  if (!raw.startsWith(keyword, index)) {
    return false;
  }
  const prev = index > 0 ? raw[index - 1]! : ' ';
  const next =
    index + keyword.length < raw.length ? raw[index + keyword.length]! : ' ';
  return isDelimiterOrWhitespace(prev) && isDelimiterOrWhitespace(next);
}

function findNextKeyword(
  raw: string,
  fromIndex: number,
  keyword: string,
): number {
  let idx = raw.indexOf(keyword, fromIndex);
  while (idx !== -1) {
    if (isKeywordAt(raw, idx, keyword)) {
      return idx;
    }
    idx = raw.indexOf(keyword, idx + keyword.length);
  }
  return -1;
}

function findInlineImageEnd(stream: string, fromIndex: number): number {
  let idx = stream.indexOf('EI', fromIndex);
  while (idx !== -1) {
    if (isKeywordAt(stream, idx, 'EI')) {
      return idx + 2;
    }
    idx = stream.indexOf('EI', idx + 2);
  }
  return -1;
}

function isWhitespace(ch: string): boolean {
  return (
    ch === ' ' ||
    ch === '\t' ||
    ch === '\n' ||
    ch === '\r' ||
    ch === '\f' ||
    ch === '\0'
  );
}

function isDelimiterOrWhitespace(ch: string): boolean {
  return (
    isWhitespace(ch) ||
    ch === '(' ||
    ch === ')' ||
    ch === '<' ||
    ch === '>' ||
    ch === '[' ||
    ch === ']' ||
    ch === '{' ||
    ch === '}' ||
    ch === '/' ||
    ch === '%'
  );
}

function normalizeInlineWhitespace(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function countMeaningfulChars(value: string): number {
  const matches = value.match(/[\p{L}\p{N}]/gu);
  return matches ? matches.length : 0;
}

function refKey(ref: PdfObjectRef): string {
  return `${ref.objNum} ${ref.genNum}`;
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
