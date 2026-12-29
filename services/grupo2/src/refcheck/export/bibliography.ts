import { ProblemException } from '../../shared/problem.js';
import type { ReferenceResult } from '../analysis/analysis.js';
import type { BibRecord } from '../analysis/parse.js';

type Style = 'apa' | 'ieee';
const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
const line = (value: string) => value.replace(/\s+/g, ' ').trim();
function name(value: string) {
  const [family = '', ...rest] = line(value).split(',');
  return { family: family.trim(), given: rest.join(',').trim() };
}

// Map only the fields supported by the G2 contract. No assumption about an unknown publisher.
export function toCsl(id: string, record: BibRecord) {
  return {
    id, type: record.volume || record.pages ? 'article-journal' : record.isbn ? 'book' : 'document',
    author: record.authors.map(name),
    issued: record.year ? { 'date-parts': [[record.year]] } : undefined,
    title: record.title, 'container-title': record.container, volume: record.volume, page: record.pages,
    DOI: record.doi, ISBN: record.isbn,
  };
}

type Item = ReturnType<typeof toCsl>;
type Variable = 'author' | 'issued' | 'title' | 'container-title' | 'volume' | 'page' | 'DOI' | 'ISBN';
type Element = [variable: Variable, prefix?: string, suffix?: string];
type Profile = { id: string; delimiter: string; layout: Element[] };

// Versioned plain-text layouts over CSL-JSON, deliberately restricted to BibRecord fields.
const profiles: Record<Style, Profile> = {
  apa: {
    id: 'g2-apa7-es-v1', delimiter: '. ',
    layout: [['author'], ['issued', '(', ')'], ['title'], ['container-title'], ['volume', ', '], ['page', ', ']],
  },
  ieee: {
    id: 'g2-ieee-es-v1', delimiter: ', ',
    layout: [['author'], ['title', '“', '”'], ['container-title'], ['volume', 'vol. '], ['page', 'pp. '], ['issued']],
  },
};

function formatAuthors(item: Item, style: Style) {
  const names = item.author.map(({ family, given }) => {
    if (!given) return family;
    const initials = given.split(/\s+/).map(word => word.charAt(0).toUpperCase() + '.').join(' ');
    return style === 'apa' ? family + ', ' + initials : initials + ' ' + family;
  });
  if (names.length < 2) return names[0] ?? '';
  const last = names.pop() ?? '';
  return names.join(', ') + (style === 'apa' ? ', & ' : ' y ') + last;
}

function render(item: Item, style: Style) {
  const profile = profiles[style];
  let text = '';
  for (const [variable, prefix = '', suffix = ''] of profile.layout) {
    const value = variable === 'author' ? formatAuthors(item, style)
      : variable === 'issued' ? item.issued?.['date-parts'][0]?.[0] : item[variable];
    if (!value) continue;
    const delimiter = prefix === ', ' ? '' : profile.delimiter;
    if (text) text += delimiter === '. ' && /[.!?]$/.test(text) ? ' ' : delimiter;
    text += (text || prefix !== ', ' ? prefix : '') + String(value) + suffix;
  }
  if (text && !/[.!?]$/.test(text)) text += '.';
  if (item.DOI) text += (style === 'apa' ? ' https://doi.org/' : ' doi: ') + item.DOI;
  else if (item.ISBN) text += ' ISBN ' + item.ISBN;
  return line(text);
}

export function bibliography(auditId: string, auditVersion: number, style: unknown, references: ReferenceResult[]) {
  if (style !== 'apa' && style !== 'ieee') throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');
  const omittedDuplicates: string[] = [];
  const rows = [...references].sort((a, b) => a.position - b.position).flatMap(ref => {
    if (ref.status === 'duplicate') {
      omittedDuplicates.push(ref.referenceId);
      return [];
    }
    const official = (ref.status === 'verified' || ref.status === 'with_discrepancies') && ref.matchedRecord;
    const item = toCsl(ref.referenceId, official ? official.record : ref.parsed);
    const raw = line(ref.rawText).replace(/^\[\d+\]\s*/, '');
    const formatted = item.title ? render(item, style) : raw;
    const key = item.author.map(a => a.family + ' ' + a.given).join(', ') || item.title || raw;
    return [{ key, year: item.issued?.['date-parts'][0]?.[0] ?? 0, title: item.title ?? raw,
      position: ref.position, referenceId: ref.referenceId, status: ref.status, formatted,
      basis: official ? 'official_record' : 'as_written' }];
  });
  if (style === 'apa') {
    rows.sort((a, b) => collator.compare(a.key, b.key) || a.year - b.year ||
      collator.compare(a.title, b.title) || a.position - b.position);
  }
  const entries = rows.map(({ referenceId, status, basis, formatted }, index) => ({
    referenceId, order: index + 1, status, basis,
    formatted: style === 'ieee' ? '[' + (index + 1) + '] ' + formatted : formatted,
  }));
  return { auditId, auditVersion, style, cslStyle: profiles[style].id, entries, omittedDuplicates,
    text: entries.map(entry => entry.formatted).join('\n') };
}
