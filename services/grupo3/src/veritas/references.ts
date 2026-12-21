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

function finding(citation: string, source: Provider, match: Match, work?: Work) {
  const publication = work?.publication ?? 'unknown';
  return {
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
  for (const source of ['Crossref', 'OpenAlex'] as const) {
    let works: Work[];
    try {
      works = await search(source, key, send);
    } catch {
      failed = source;
      continue;
    }
    if (works.length > 1) return finding(citation, source, 'ambiguous');
    if (works.length === 1) return finding(citation, source, 'matched', works[0]);
  }
  return failed ? finding(citation, failed, 'unavailable') : finding(citation, 'OpenAlex', 'not_found');
}

// The caller supplies approved bibliographic keys and the transport explicitly.
export async function checkReferences(references: readonly Reference[], send: Send) {
  if (references.length > 100) throw new RangeError('At most 100 citations are supported');
  if (references.some((r) => !r.citation.trim())) throw new RangeError('Missing citation');
  const keys = references.map(bibliographicKey);
  const findings: Omit<ReturnType<typeof finding>, 'work'>[] = [];
  const records: (Work | null)[] = [];
  const missingFields: string[] = [];
  for (const [index, reference] of references.entries()) {
    const { work, ...result } = await resolve(reference.citation, keys[index]!, send);
    records.push(work);
    if (result.match === 'unavailable') missingFields.push('findings[' + index + '].recordUrl');
    findings.push(result);
  }
  if (findings.length && missingFields.length === findings.length) throw new SourcesUnavailable();
  const warnings: string[] = [];
  if (findings.some((item) => item.match === 'matched')) {
    warnings.push('Indicador orientativo por tipo de publicación. No certifica la afirmación.');
  }
  if (findings.some((item) => item.match === 'not_found')) {
    warnings.push('Una búsqueda sin resultados no demuestra que la referencia sea inventada.');
  }
  if (missingFields.length) warnings.push('No se pudieron consultar todas las fuentes.');
  return { findings, missingFields, warnings, records };
}
