export interface BibRecord {
  authors: string[];
  year: number | null;
  title: string | null;
  container: string | null;
  volume: string | null;
  pages: string | null;
  doi: string | null;
  isbn: string | null;
}

export const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const clean = (text: string) => text.trim().replace(/^[,.:;\s]+|[,.:;\s]+$/g, '') || null;
const year = /\b(?:1[5-9]\d{2}|20\d{2}|2100)[a-z]?\b/i;
const pages = /\b(\d+)\s*[-–—]\s*(\d+)\b/;
const author = (value: string) => value.trim().replace(/^((?:\p{L}\.\s*){1,5})([^,]+)$/u, '$2, $1').trim();

const links = /(?:https?:\/\/|\b(?:dx\.|www\.)?doi\.org\/)[^\s"<>]+/gi;

/** The DOI in the path of a link. The query and the fragment are not part of it, and can carry private data. */
function linkedDoi(link: string) {
  const path = link.replace(/[?#].*$/, '');
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // Someone wrote a "%" that does not encode anything.
  }
  return /\b10\.\d{4,9}\/[^\s"]+/.exec(decoded)?.[0];
}

/** A DOI can contain brackets, but not close one that it never opened, as in "(doi:10.1/a)". */
function readDoi(text: string) {
  const linked = text.match(links)?.map(linkedDoi).find(Boolean);
  let doi = (linked ?? /\b10\.\d{4,9}\/[^\s"<>]+/.exec(text.replace(links, ''))?.[0])?.replace(/[.,;:]+$/, '');
  while (doi?.endsWith(')') && doi.split(')').length > doi.split('(').length) doi = doi.slice(0, -1).replace(/[.,;:]+$/, '');
  return doi?.toLowerCase() ?? null;
}

export function readIsbn(text: string) {
  const value = /\bISBN(?:-1[03])?:?\s*([\dX][\dX -]{8,23}[\dX])/i.exec(text)?.[1]?.replace(/[ -]/g, '').toUpperCase();
  return value && /^(?:\d{9}[\dX]|\d{13})$/.test(value) ? value : null;
}

function parseAuthors(value: string) {
  // A comma in "Valencia Martínez, N. A." introduces initials, not an IEEE co-author.
  const separator = /^\p{L}\./u.test(value)
    ? /,\s*(?=\p{L}\.)/u
    : /,\s*(?=[\p{L}\p{M}’' -]+,\s*\p{L}\.)/u;
  return value.split(/,?\s+(?:&|y|and)\s+|;\s*/u).flatMap(part => part.split(separator)).filter(Boolean).map(author);
}

export function parse(input: string): BibRecord {
  // Keep the original entry separately. Bound parsing work on a malformed single paragraph.
  const raw = input.slice(0, 4096).replace(/[\uD800-\uDBFF]$/u, '');
  const doi = readDoi(raw);
  const text = raw.replace(/^\s*\[\d+\]\s*/, '')
    .replace(links, '').replace(/(?:doi:\s*)?10\.\d{4,9}\/[^\s]+/gi, '')
    .replace(/\bISBN(?:-1[03])?:?\s*[\dX][\dX -]{8,23}[\dX]/gi, '').trim();
  const quoted = /["“]([^"”]+)["”]/.exec(text);
  const date = /\((\d{4}[a-z]?|s\.\s*f\.|n\.\s*d\.)\)/i.exec(text);
  const when = date ?? year.exec(text);
  const pivot = quoted ?? when;
  const before = pivot ? text.slice(0, pivot.index).trim().replace(/[,;]$/, '') : '';
  const rest = pivot ? text.slice(pivot.index + pivot[0].length).replace(/^[.,\s]+/, '') : '';
  const parts = rest.split(/\.\s+/, 2);
  const title = clean(quoted?.[1] ?? parts[0] ?? '');
  const publication = quoted ? rest : parts[1] ?? '';
  const range = pages.exec(publication);
  const volume = /(?:\bvol\.?\s*|,\s*)(\d{1,3})(?:\(\d+\))?(?=,|\.|$)/i.exec(publication)?.[1];
  const number = Number(when?.[0].match(/\d{4}/)?.[0]);
  return {
    authors: parseAuthors(before),
    title, year: number >= 1000 && number <= 2100 ? number : null,
    container: clean(publication.split(',')[0] ?? ''), volume: volume ?? null,
    pages: range ? range[1] + '-' + range[2] : null, doi,
    isbn: readIsbn(raw),
  };
}
