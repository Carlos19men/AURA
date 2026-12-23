import {
  InternalXlsxParseError,
  type ParsedRelationship,
} from './xlsx-errors.js';
import {
  XlsxParserErrorCode,
  XlsxParserErrorMessage,
  XlsxParserLimits,
} from './xlsx-parser.constants.js';

/** Builds the OOXML `.rels` path corresponding to a package part path. */
export function buildRelsPath(partPath: string): string {
  const cleaned = partPath.replace(/^\/+/, '');
  const lastSlash = cleaned.lastIndexOf('/');
  if (lastSlash === -1) {
    return `_rels/${cleaned}.rels`;
  }
  const dir = cleaned.slice(0, lastSlash);
  const file = cleaned.slice(lastSlash + 1);
  return `${dir}/_rels/${file}.rels`;
}

/** Resolves a relative relationship target against a base OOXML part path. */
export function resolveRelativeZipPath(
  basePartPath: string,
  target: string,
): string {
  const cleanedTarget = target.replace(/\\/g, '/').trim();
  if (!cleanedTarget) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.EMPTY_REL_TARGET,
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
          XlsxParserErrorCode.XLSX_CORRUPT,
          XlsxParserErrorMessage.REL_ESCAPES_ROOT,
        );
      }
      stack.pop();
    } else {
      stack.push(segment);
    }
  }
  return stack.join('/');
}

/** Parses all `<Relationship>` elements from an OOXML `.rels` document. */
export function parseRelationshipsXml(relsXml: string): ParsedRelationship[] {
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

/** Extracts concatenated text runs from an OOXML shared string or inline string fragment. */
export function extractTextRuns(xmlFragment: string): string {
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

/** Parses XML attributes from a tag attribute substring and decodes entities. */
export function parseXmlAttributes(attrText: string): Record<string, string> {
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

/** Decodes standard and numeric XML character entities. */
export function decodeXmlText(text: string): string {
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
            return Number.isFinite(code) &&
              code >= 0 &&
              code <= XlsxParserLimits.MAX_CODE_POINT
              ? String.fromCodePoint(code)
              : full;
          }
          if (entity.startsWith('#')) {
            const code = Number.parseInt(entity.slice(1), 10);
            return Number.isFinite(code) &&
              code >= 0 &&
              code <= XlsxParserLimits.MAX_CODE_POINT
              ? String.fromCodePoint(code)
              : full;
          }
          return full;
        }
      }
    },
  );
}

/** Decodes OOXML `_xHHHH_` character escape sequences. */
export function decodeOoxmlEscapes(text: string): string {
  if (!text.includes('_x')) {
    return text;
  }
  return text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => {
    const code = Number.parseInt(hex, 16);
    return String.fromCharCode(code);
  });
}
