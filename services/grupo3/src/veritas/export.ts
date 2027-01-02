import { success } from '../shared/http.js';
import type { Work } from './providers.js';
import type { ReviewResult } from './review.js';
import { renderFindings, reviewWarnings } from './report.js';

export type Style = 'report' | 'apa7' | 'ieee';

// Match RefCheck's Spanish ordering. Distinct identifiers keep their input order on ties.
const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
const authorKey = (work: Work) => work.authors.map((a) => a.family + ' ' + a.given).join(', ');
function apaOrder(a: Work, b: Work) {
  return (
    collator.compare(authorKey(a), authorKey(b)) || a.year! - b.year! || collator.compare(a.title, b.title)
  );
}

function warnPositions(warnings: string[], label: string, positions: number[]) {
  // Up to 100 references. Each notice must fit the 128-character metadata limit.
  for (let i = 0; i < positions.length; i += 20)
    warnings.push(label + ' · ' + positions.slice(i, i + 20).join(', '));
}

function entry(work: Work, style: 'apa7' | 'ieee', number: number) {
  const names = work.authors.map((author) => {
    const initials = author.given
      .trim()
      .split(/\s+/)
      .map((word) => word[0] + '.')
      .join(' ');
    return style === 'apa7' ? author.family + ', ' + initials : initials + ' ' + author.family;
  });
  const and = style === 'apa7' ? ' & ' : ' and ';
  const authors =
    names.length <= 2 ? names.join(and) : names.slice(0, -1).join(', ') + ',' + and + names.at(-1);
  const title = work.title.replace(/\.$/, '');
  const details = [
    work.venue,
    work.volume && work.volume + (work.issue ? '(' + work.issue + ')' : ''),
    work.pages,
  ]
    .filter(Boolean)
    .join(', ');
  if (style === 'apa7')
    return authors + ' (' + work.year + '). ' + title + '. ' + (details ? details + '. ' : '') + work.url;
  const label =
    work.publication === 'journal' || work.publication === 'conference' ? '“' + title + ',”' : title + ',';
  return (
    '[' +
    number +
    '] ' +
    authors +
    ', ' +
    label +
    ' ' +
    (details ? details + ', ' : '') +
    work.year +
    '. ' +
    (work.doi ? 'doi: ' + work.doi + '.' : work.url)
  );
}

export function textExport(result: ReviewResult, style: Style) {
  const warnings = reviewWarnings(result);
  const missing = [...result.missingFields];
  let content: string;
  if (style === 'report') {
    content = renderFindings(result);
  } else {
    // The provider normalizes each DOI or OpenAlex identifier to one canonical URL.
    const unique = new Map<string, Work>();
    const duplicates: number[] = [];
    const notices = { corrected: new Set<string>(), retracted: new Set<string>() };
    for (const [i, work] of result.records.entries()) {
      if (!work?.authors.length || !work.year || !work.title.trim()) continue;
      if (work.notice === 'corrected' || work.notice === 'retracted') notices[work.notice].add(work.url);
      if (unique.has(work.url)) duplicates.push(result.citationPositions?.[i] ?? i + 1);
      else unique.set(work.url, work);
    }
    const works = [...unique.values()];
    if (style === 'apa7') works.sort(apaOrder);
    const rows = works.map((work, i) => entry(work, style, i + 1));
    for (const kind of ['corrected', 'retracted'] as const) {
      const positions = works.flatMap((work, i) => (notices[kind].has(work.url) ? [i + 1] : []));
      const label = kind === 'corrected' ? 'Corrección' : 'Retiro';
      warnPositions(warnings, label + ' · Posición en la bibliografía', positions);
    }
    const source = result.citationPositions || result.citationCount === result.records.length;
    warnPositions(
      warnings,
      'Duplicadas omitidas · Posición en ' + (source ? 'el borrador' : 'la revisión'),
      duplicates,
    );
    const omitted = result.citationCount - rows.length - duplicates.length;
    if (omitted) {
      warnings.push('Referencias omitidas por falta de datos o de una coincidencia única · ' + omitted);
      if (missing.length < 100) missing.push('bibliography');
    }
    if (!rows.length) warnings.push('La bibliografía está vacía.');
    content = rows.length ? rows.join('\n') + '\n' : '';
  }
  return success(
    { filename: 'veritas-' + style + '.txt', mediaType: 'text/plain', content },
    warnings,
    missing,
  );
}
