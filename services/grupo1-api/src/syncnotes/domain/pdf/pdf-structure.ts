import {
  extractDirectLength,
  extractRefArrayFromDict,
  extractRefFromDict,
  extractStringFieldFromDict,
  findFirstObjectByType,
  hasEncryptEntry,
  hasType,
  resolveDictionaryEntry,
} from './pdf-dict.js';
import {
  PdfDictKey,
  PdfKeyword,
  PdfParserErrorCode,
  PdfParserErrorMessage,
  PdfParserLimits,
  PdfParserMessageBuilder,
} from './pdf-parser.constants.js';
import {
  InternalPdfParseError,
  type ParsedPdfObject,
  type PdfObjectRef,
  type PdfPageNode,
  type PdfStructureResult,
} from './pdf-parser.types.js';
import {
  findMatchingDictEnd,
  findNextKeyword,
  isKeywordAt,
  refKey,
  skipComment,
  skipHexString,
  skipLiteralString,
} from './pdf-syntax.js';

/** Parses top-level PDF structure, validates header/EOF/encryption, and collects pages. */
export function parsePdfStructure(
  buffer: Buffer,
  maxPages: number,
): PdfStructureResult {
  if (buffer.length === 0) {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserErrorMessage.EMPTY_CONTENT,
    );
  }

  const raw = buffer.toString('latin1');
  const headerSlice = raw.slice(0, PdfParserLimits.HEADER_SLICE_LENGTH);
  if (!/^[\s\0]*%PDF-\d+\.\d+/.test(headerSlice)) {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserErrorMessage.INVALID_HEADER,
    );
  }

  const tailSlice = raw.slice(
    Math.max(0, raw.length - PdfParserLimits.TAIL_SLICE_LENGTH),
  );
  if (!tailSlice.includes(PdfKeyword.EOF)) {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserErrorMessage.MISSING_EOF,
    );
  }

  const objects = parseIndirectObjects(raw, buffer);
  if (objects.size === 0) {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserErrorMessage.NO_INDIRECT_OBJECTS,
    );
  }

  const trailerDicts = extractTrailerDictionaries(raw);
  assertNotEncrypted(trailerDicts, objects);

  const rootRef = resolveRootRef(trailerDicts, objects);
  const catalogObj = rootRef
    ? objects.get(refKey(rootRef))
    : findFirstObjectByType(objects, PdfDictKey.CATALOG);
  if (!catalogObj || !catalogObj.dict) {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserErrorMessage.MISSING_CATALOG,
    );
  }

  const pagesRef = extractRefFromDict(catalogObj.dict, PdfDictKey.PAGES);
  const pagesRoot = pagesRef
    ? objects.get(refKey(pagesRef))
    : findFirstObjectByType(objects, PdfDictKey.PAGES);
  if (!pagesRoot || !pagesRoot.dict) {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserErrorMessage.MISSING_PAGE_TREE,
    );
  }

  const pageNodes: PdfPageNode[] = [];
  collectPages(pagesRoot, null, objects, new Set<string>(), pageNodes);

  if (pageNodes.length === 0) {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserErrorMessage.EMPTY_PAGE_TREE,
    );
  }

  if (pageNodes.length > maxPages) {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_PAGE_LIMIT_EXCEEDED,
      PdfParserMessageBuilder.pageLimitExceeded(pageNodes.length, maxPages),
    );
  }

  const infoRef = resolveInfoRef(trailerDicts, objects);
  let infoTitle: string | null = null;
  if (infoRef) {
    const infoObj = objects.get(refKey(infoRef));
    if (infoObj?.dict) {
      infoTitle = extractStringFieldFromDict(infoObj.dict, PdfDictKey.TITLE);
    }
  }

  return { objects, pageNodes, infoTitle };
}

function assertNotEncrypted(
  trailerDicts: string[],
  objects: Map<string, ParsedPdfObject>,
): void {
  for (const dict of trailerDicts) {
    if (hasEncryptEntry(dict)) {
      throw new InternalPdfParseError(
        PdfParserErrorCode.PDF_ENCRYPTED,
        PdfParserErrorMessage.ENCRYPTED_UNSUPPORTED,
      );
    }
  }
  for (const obj of objects.values()) {
    if (
      obj.dict &&
      (hasType(obj.dict, PdfDictKey.ENCRYPT) ||
        (hasType(obj.dict, PdfDictKey.XREF) && hasEncryptEntry(obj.dict)))
    ) {
      throw new InternalPdfParseError(
        PdfParserErrorCode.PDF_ENCRYPTED,
        PdfParserErrorMessage.ENCRYPTED_UNSUPPORTED,
      );
    }
  }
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

function readStreamPayload(
  raw: string,
  buffer: Buffer,
  streamKeywordIndex: number,
  dict: string | null,
): { stream: Buffer; nextIndex: number } {
  let streamStart = streamKeywordIndex + PdfKeyword.STREAM.length;
  if (raw[streamStart] === '\r' && raw[streamStart + 1] === '\n') {
    streamStart += 2;
  } else if (raw[streamStart] === '\n') {
    streamStart += 1;
  } else if (raw[streamStart] === '\r') {
    streamStart += 1;
  } else {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserErrorMessage.MALFORMED_STREAM_HEADER,
    );
  }

  const directLength = dict ? extractDirectLength(dict) : null;
  let streamEnd = -1;
  let afterEndStream = -1;

  if (directLength !== null) {
    const candidateEnd = streamStart + directLength;
    if (candidateEnd > raw.length) {
      throw new InternalPdfParseError(
        PdfParserErrorCode.PDF_CORRUPT,
        PdfParserErrorMessage.TRUNCATED_STREAM,
      );
    }
    let probe = candidateEnd;
    while (
      probe < raw.length &&
      (raw[probe] === '\r' || raw[probe] === '\n' || raw[probe] === ' ')
    ) {
      probe += 1;
    }
    if (raw.startsWith(PdfKeyword.ENDSTREAM, probe)) {
      streamEnd = candidateEnd;
      afterEndStream = probe + PdfKeyword.ENDSTREAM.length;
    }
  }

  if (streamEnd === -1) {
    const endStreamIdx = raw.indexOf(PdfKeyword.ENDSTREAM, streamStart);
    if (endStreamIdx === -1) {
      throw new InternalPdfParseError(
        PdfParserErrorCode.PDF_CORRUPT,
        PdfParserErrorMessage.UNTERMINATED_STREAM,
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
    afterEndStream = endStreamIdx + PdfKeyword.ENDSTREAM.length;
  }

  const endObjIdx = findNextKeyword(raw, afterEndStream, PdfKeyword.ENDOBJ);
  if (endObjIdx === -1) {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserErrorMessage.UNTERMINATED_OBJECT_AFTER_STREAM,
    );
  }

  return {
    stream: buffer.subarray(streamStart, streamEnd),
    nextIndex: endObjIdx + PdfKeyword.ENDOBJ.length,
  };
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
      if (isKeywordAt(raw, i, PdfKeyword.STREAM)) {
        const dict =
          firstDictStart !== -1 && firstDictEnd !== -1
            ? raw.slice(firstDictStart, firstDictEnd)
            : null;
        const payload = readStreamPayload(raw, buffer, i, dict);
        return {
          body: raw.slice(startIndex, i).trim(),
          dict,
          stream: payload.stream,
          nextIndex: payload.nextIndex,
        };
      }

      if (isKeywordAt(raw, i, PdfKeyword.ENDOBJ)) {
        const dict =
          firstDictStart !== -1 && firstDictEnd !== -1
            ? raw.slice(firstDictStart, firstDictEnd)
            : null;
        return {
          body: raw.slice(startIndex, i).trim(),
          dict,
          stream: null,
          nextIndex: i + PdfKeyword.ENDOBJ.length,
        };
      }
    }

    i += 1;
  }

  throw new InternalPdfParseError(
    PdfParserErrorCode.PDF_CORRUPT,
    PdfParserErrorMessage.UNTERMINATED_OBJECT,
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

function resolveTrailerRef(
  trailerDicts: string[],
  objects: Map<string, ParsedPdfObject>,
  key: string,
): PdfObjectRef | null {
  for (let i = trailerDicts.length - 1; i >= 0; i -= 1) {
    const ref = extractRefFromDict(trailerDicts[i]!, key);
    if (ref) {
      return ref;
    }
  }
  for (const obj of objects.values()) {
    if (obj.dict && hasType(obj.dict, PdfDictKey.XREF)) {
      const ref = extractRefFromDict(obj.dict, key);
      if (ref) {
        return ref;
      }
    }
  }
  return null;
}

function resolveRootRef(
  trailerDicts: string[],
  objects: Map<string, ParsedPdfObject>,
): PdfObjectRef | null {
  return resolveTrailerRef(trailerDicts, objects, PdfDictKey.ROOT);
}

function resolveInfoRef(
  trailerDicts: string[],
  objects: Map<string, ParsedPdfObject>,
): PdfObjectRef | null {
  return resolveTrailerRef(trailerDicts, objects, PdfDictKey.INFO);
}

function collectPages(
  node: ParsedPdfObject,
  inheritedResources: string | null,
  objects: Map<string, ParsedPdfObject>,
  visited: Set<string>,
  result: PdfPageNode[],
): void {
  if (visited.has(node.key)) {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserErrorMessage.CYCLIC_PAGE_TREE,
    );
  }
  visited.add(node.key);

  if (!node.dict) {
    throw new InternalPdfParseError(
      PdfParserErrorCode.PDF_CORRUPT,
      PdfParserErrorMessage.MISSING_NODE_DICT,
    );
  }

  const nodeResources =
    resolveDictionaryEntry(node.dict, PdfDictKey.RESOURCES, objects) ??
    inheritedResources;

  if (hasType(node.dict, PdfDictKey.PAGE)) {
    result.push({ obj: node, inheritedResources: nodeResources });
    return;
  }

  if (hasType(node.dict, PdfDictKey.PAGES)) {
    const kidsRefs = extractRefArrayFromDict(node.dict, PdfDictKey.KIDS);
    if (!kidsRefs) {
      throw new InternalPdfParseError(
        PdfParserErrorCode.PDF_CORRUPT,
        PdfParserErrorMessage.MISSING_KIDS_ARRAY,
      );
    }
    for (const ref of kidsRefs) {
      const child = objects.get(refKey(ref));
      if (!child) {
        throw new InternalPdfParseError(
          PdfParserErrorCode.PDF_CORRUPT,
          PdfParserMessageBuilder.missingPageTreeObject(refKey(ref)),
        );
      }
      collectPages(child, nodeResources, objects, visited, result);
    }
    return;
  }

  throw new InternalPdfParseError(
    PdfParserErrorCode.PDF_CORRUPT,
    PdfParserErrorMessage.UNEXPECTED_PAGE_TREE_NODE,
  );
}
