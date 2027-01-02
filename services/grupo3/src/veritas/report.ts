import type { ReviewResult } from './review.js';

const notices = {
  retracted: 'Retiro',
  corrected: 'Corrección',
  none_reported: 'Sin aviso registrado',
  unknown: 'Estado desconocido',
};
const types = {
  journal: 'Revista',
  conference: 'Congreso',
  preprint: 'Prepublicación',
  other: 'Otro tipo',
  unknown: 'Tipo desconocido',
};
const matches = {
  matched: 'Coincidencia',
  ambiguous: 'Varias candidatas',
  not_found: 'Sin resultados',
  unavailable: 'Consulta no disponible',
};
const messages = new Map([
  ['NO_CITATIONS', 'No se detectaron citas. Revise el texto original.'],
  ['CLAIM_LIMIT', 'Solo se muestran las primeras 200 afirmaciones.'],
  ['CHECK_EXTRACTION', 'La extracción necesita revisión manual.'],
]);
const support =
  'Respaldo sin determinar. Compruebe la cita, la obra y la ubicación del pasaje. Valore la afirmación en su contexto.';
const explain = (warning: string) => messages.get(warning) ?? warning;

// The chat can show results without the student downloading the text report.
export function reviewWarnings(result: ReviewResult) {
  const warnings = result.warnings.map(explain);
  if (result.claims.length) warnings.push(support);
  return warnings;
}

export function renderFindings(result: ReviewResult): string {
  const lines = ['VeritasAcademia', result.partial ? 'Revisión parcial' : 'Revisión de fuentes'];
  lines.push(...result.warnings.map(explain));
  if (result.claims.length) {
    lines.push('', 'Afirmaciones del borrador', support);
    for (const claim of result.claims) lines.push('• ' + claim);
  }
  for (const item of result.findings) {
    const indicator = item.score === null ? '' : ' · ' + item.score + '/100';
    lines.push(
      '',
      item.citation,
      matches[item.match] + ' · ' + item.source + ' · ' + item.checkedAt,
      notices[item.notice] + ' · ' + types[item.publication] + indicator,
    );
    if (item.recordUrl) lines.push(item.recordUrl);
    for (const option of item.alternatives) {
      lines.push('Para comparar · ' + option.title, option.url, option.reason);
    }
  }
  return lines.join('\n');
}
