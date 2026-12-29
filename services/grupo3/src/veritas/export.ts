import { success } from '../shared/http.js';
import type { Work } from './providers.js';
import type { ReviewResult } from './review.js';
import { renderFindings, reviewWarnings } from './report.js';

export type Style = 'report' | 'apa7' | 'ieee';

// Plain-text subset for complete records. Preserve source order per the Group 3 proposal.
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
    const rows: string[] = [];
    const notices = { corrected: [] as number[], retracted: [] as number[] };
    for (const work of result.records) {
      if (!work?.authors.length || !work.year || !work.title.trim()) continue;
      rows.push(entry(work, style, rows.length + 1));
      if (work.notice === 'corrected' || work.notice === 'retracted') notices[work.notice].push(rows.length);
    }
    // Refer to the exported order. Keep each warning under the 128-character limit.
    for (const kind of ['corrected', 'retracted'] as const) {
      const label = kind === 'corrected' ? 'Corrección' : 'Retiro';
      const positions = notices[kind];
      for (let i = 0; i < positions.length; i += 20)
        warnings.push(label + ' · Posición en la bibliografía · ' + positions.slice(i, i + 20).join(', '));
    }
    const omitted = result.citationCount - rows.length;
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
