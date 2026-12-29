import { inflateSync } from 'node:zlib';
import {
  extractDictValueRaw,
  extractFilterNames,
  resolveDictionaryEntry,
} from './pdf-dict.js';
import {
  PdfDictKey,
  PdfFilterName,
  PdfOperator,
  PdfParserErrorCode,
  PdfParserErrorMessage,
  PdfParserLimits,
  PdfParserMessageBuilder,
} from './pdf-parser.constants.js';
import {
  InternalPdfParseError,
  type ParsedPageContent,
  type ParsedPdfObject,
  type PdfObjectRef,
  type RawTextLine,
  type StreamToken,
} from './pdf-parser.types.js';
import { tokenizeContentStream } from './pdf-stream-tokenizer.js';
import { normalizeInlineWhitespace, refKey } from './pdf-syntax.js';

/** Extracts raw text lines and image presence for a single PDF page object. */
export function extractPageContent(
  pageObj: ParsedPdfObject,
  resourcesDict: string | null,
  objects: Map<string, ParsedPdfObject>,
  pageNumber: number,
): ParsedPageContent {
  if (!pageObj.dict) {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserMessageBuilder.missingPageDict(pageNumber),
    );
  }

  const imageXObjects = collectImageXObjects(resourcesDict, objects);
  const ownResources = resolveDictionaryEntry(
    pageObj.dict,
    PdfDictKey.RESOURCES,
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
        PdfParserErrorCode.PDF_CORRUPT,
        PdfParserMessageBuilder.missingContentStream(refKey(ref), pageNumber),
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

  const xObjectDict = resolveDictionaryEntry(
    resourcesDict,
    PdfDictKey.XOBJECT,
    objects,
  );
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

  const fontDict = resolveDictionaryEntry(
    resourcesDict,
    PdfDictKey.FONT,
    objects,
  );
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
  const value = extractDictValueRaw(pageDict, PdfDictKey.CONTENTS);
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
    PdfParserErrorCode.PDF_CORRUPT,
    PdfParserErrorMessage.INVALID_CONTENTS_ENTRY,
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
    if (
      filter === PdfFilterName.FLATE_DECODE ||
      filter === PdfFilterName.FLATE_SHORT
    ) {
      try {
        current = inflateSync(current);
      } catch {
        throw new InternalPdfParseError(
          PdfParserErrorCode.PDF_CORRUPT,
          PdfParserMessageBuilder.corruptFlateStream(pageNumber),
        );
      }
    } else if (
      filter === PdfFilterName.ASCII_HEX_DECODE ||
      filter === PdfFilterName.ASCII_HEX_SHORT
    ) {
      current = decodeAsciiHex(current);
    } else {
      throw new InternalPdfParseError(
        PdfParserErrorCode.PDF_EXTRACTION_FAILED,
        PdfParserMessageBuilder.unsupportedStreamFilter(filter, pageNumber),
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
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserErrorMessage.CORRUPT_ASCII_HEX,
    );
  }
  const padded = body.length % 2 === 1 ? `${body}0` : body;
  return Buffer.from(padded, 'hex');
}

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
  let currentFontSize: number = PdfParserLimits.DEFAULT_FONT_SIZE;
  let currentY: number | null = null;
  let activeLine: RawTextLine | null = null;
  let pendingNewParagraph = false;

  const flushLine = () => {
    if (activeLine) {
      const normalized = normalizeInlineWhitespace(activeLine.text);
      if (normalized.length > 0) {
        lines.push({ ...activeLine, text: normalized });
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
    if (op === PdfOperator.BI) {
      hasImageContent = true;
      operands = [];
      continue;
    }

    if (op === PdfOperator.DO) {
      const nameToken = operands[operands.length - 1];
      if (nameToken?.type === 'name' && imageXObjects.has(nameToken.value)) {
        hasImageContent = true;
      }
      operands = [];
      continue;
    }

    if (op === PdfOperator.BT) {
      inTextObject = true;
      currentY = null;
      operands = [];
      continue;
    }

    if (op === PdfOperator.ET) {
      flushLine();
      inTextObject = false;
      currentY = null;
      pendingNewParagraph = true;
      operands = [];
      continue;
    }

    if (inTextObject) {
      if (op === PdfOperator.TF && operands.length >= 2) {
        const fontToken = operands[operands.length - 2];
        const sizeToken = operands[operands.length - 1];
        if (fontToken?.type === 'name') {
          currentFontName = fontToken.value;
        }
        if (sizeToken?.type === 'number' && sizeToken.value > 0) {
          currentFontSize = sizeToken.value;
        }
      } else if (
        (op === PdfOperator.TD_LOWER || op === PdfOperator.TD_UPPER) &&
        operands.length >= 2
      ) {
        const tyToken = operands[operands.length - 1];
        const ty = tyToken?.type === 'number' ? tyToken.value : 0;
        if (Math.abs(ty) > PdfParserLimits.MIN_Y_DELTA) {
          startNewLine(Math.abs(ty));
        }
        if (currentY !== null) {
          currentY += ty;
        }
      } else if (op === PdfOperator.TM && operands.length >= 6) {
        const fToken = operands[operands.length - 1];
        const y = fToken?.type === 'number' ? fToken.value : 0;
        if (
          currentY !== null &&
          Math.abs(y - currentY) > PdfParserLimits.MIN_Y_DELTA
        ) {
          startNewLine(Math.abs(y - currentY));
        }
        currentY = y;
      } else if (op === PdfOperator.T_STAR) {
        startNewLine(currentFontSize || PdfParserLimits.DEFAULT_FONT_SIZE);
      } else if (op === PdfOperator.TJ_LOWER && operands.length >= 1) {
        const textToken = operands[operands.length - 1];
        if (textToken?.type === 'string') {
          ensureLine();
          activeLine!.text += textToken.value;
        }
      } else if (op === PdfOperator.TJ_UPPER && operands.length >= 1) {
        const arrToken = operands[operands.length - 1];
        if (arrToken?.type === 'array') {
          ensureLine();
          for (const item of arrToken.items) {
            if (item.type === 'string') {
              activeLine!.text += item.value;
            } else if (
              item.type === 'number' &&
              item.value <= PdfParserLimits.TJ_SPACE_THRESHOLD &&
              activeLine!.text.length > 0 &&
              !activeLine!.text.endsWith(' ')
            ) {
              activeLine!.text += ' ';
            }
          }
        }
      } else if (op === PdfOperator.SINGLE_QUOTE && operands.length >= 1) {
        const textToken = operands[operands.length - 1];
        startNewLine(currentFontSize || PdfParserLimits.DEFAULT_FONT_SIZE);
        if (textToken?.type === 'string') {
          activeLine!.text += textToken.value;
        }
      } else if (op === PdfOperator.DOUBLE_QUOTE && operands.length >= 3) {
        const textToken = operands[operands.length - 1];
        startNewLine(currentFontSize || PdfParserLimits.DEFAULT_FONT_SIZE);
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
