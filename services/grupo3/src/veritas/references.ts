import {
  bibliographicKey,
  search,
  type Alternative,
  type Key,
  type Provider,
  type Send,
  type Work,
} from './providers.js';

export type Reference = Key & { citation: string };
const indicators = { journal: 75, conference: 60, preprint: 35, other: 20, unknown: null } as const;
type Match = 'matched' | 'ambiguous' | 'not_found' | 'unavailable';

export class SourcesUnavailable extends Error {
  readonly status = 503;
  constructor() {
    super('Metadata providers unavailable');
  }
}

function finding(citation: string, source: Provider, match: Match, work?: Work, limited = false) {
  const publication = work?.publication ?? 'unknown';
  return {
    limited,
    work: work ?? null,
    citation,
    source,
    checkedAt: new Date().toISOString(),
    match,
    recordUrl: work?.url ?? null,
    notice: work?.notice ?? 'unknown',
    publication,
    score: indicators[publication],
    alternatives: [] as Alternative[],
  };
}

async function resolve(citation: string, key: Key, send: Send) {
  let failed: Provider | undefined;
  let limited: Provider | undefined;
  let candidate: Work | undefined;
  for (const source of ['Crossref', 'OpenAlex'] as const) {
    let page;
    try {
      page = await search(source, key, send);
    } catch {
      failed = source;
      continue;
    }
    const [work] = page.works;
    if (page.works.length > 1 || (work && candidate && work.url !== candidate.url))
      return finding(citation, source, 'ambiguous');
    if (!page.complete) {
      limited ??= source;
      candidate ??= work;
      continue;
    }
    if (work) {
      // A full fallback page can confirm the first record without losing its metadata.
      if (candidate && limited) {
        if (work.notice === 'retracted' && candidate.notice !== 'retracted')
          return finding(citation, source, 'matched', { ...candidate, notice: work.notice });
        return finding(citation, limited, 'matched', candidate);
      }
      return finding(citation, source, 'matched', work);
    }
  }
  if (limited) return finding(citation, limited, 'unavailable', undefined, true);
  return failed ? finding(citation, failed, 'unavailable') : finding(citation, 'OpenAlex', 'not_found');
}

// The caller supplies approved bibliographic keys and the transport explicitly.
export async function checkReferences(references: readonly Reference[], send: Send) {
  if (references.length > 100) throw new RangeError('At most 100 citations are supported');
  if (references.some((r) => !r.citation.trim())) throw new RangeError('Missing citation');
  const keys = references.map(bibliographicKey);
  const findings: Omit<ReturnType<typeof finding>, 'work' | 'limited'>[] = [];
  const records: (Work | null)[] = [];
  const missingFields: string[] = [];
  let limitedCount = 0;
  for (const [index, reference] of references.entries()) {
    const { work, limited, ...result } = await resolve(reference.citation, keys[index]!, send);
    if (limited) limitedCount++;
    records.push(work);
    if (result.match === 'unavailable') missingFields.push('findings[' + index + '].recordUrl');
    findings.push(result);
  }
  if (findings.length && !limitedCount && missingFields.length === findings.length)
    throw new SourcesUnavailable();
  const warnings: string[] = [];
  if (findings.some((item) => item.match === 'matched')) {
    warnings.push('Indicador orientativo por tipo de publicación. No certifica la afirmación.');
  }
  if (findings.some((item) => item.match === 'not_found')) {
    warnings.push('Una búsqueda sin resultados no demuestra que la referencia sea inventada.');
  }
  if (limitedCount)
    warnings.push('La búsqueda por título y año quedó incompleta. Incluya el DOI para identificar la obra.');
  if (missingFields.length > limitedCount) warnings.push('No se pudieron consultar todas las fuentes.');
  return { findings, missingFields, warnings, records };
}
