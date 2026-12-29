export type Provider = 'Crossref' | 'OpenAlex';
export type Send = (url: URL, init: RequestInit) => Promise<Response>;
export type Key = { doi: string } | { title: string; year: number };
export type Notice = 'retracted' | 'corrected' | 'none_reported' | 'unknown';
export type Publication = 'journal' | 'conference' | 'preprint' | 'other' | 'unknown';
export type Work = {
  doi: string | null;
  url: string;
  title: string;
  year: number | null;
  publication: Publication;
  notice: Notice;
  authors: { family: string; given: string }[];
  venue: string;
  volume: string;
  issue: string;
  pages: string;
};

export function normalizeDoi(value: string) {
  const doi = value
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .toLowerCase();
  if (
    doi.length > 255 ||
    !/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/.test(doi) ||
    doi.split('/').some((part) => part === '.' || part === '..')
  )
    throw new RangeError('Invalid DOI');
  return doi;
}

// Construct a fresh allowlisted key. Never serialize a citation, claim or document as a search query.
export function bibliographicKey(input: Key): Key {
  if ('doi' in input) return { doi: normalizeDoi(input.doi) };
  const { title, year } = input;
  if (
    !title?.trim() ||
    title.length > 300 ||
    /[\r\n@]/.test(title) ||
    !Number.isInteger(year) ||
    year < 1000 ||
    year > 9999
  )
    throw new RangeError('Invalid title or year');
  return { title: title.trim(), year };
}

function endpoint(source: Provider, key: Key) {
  const crossref = source === 'Crossref';
  const url = new URL(crossref ? 'https://api.crossref.org/works' : 'https://api.openalex.org/works');
  if ('doi' in key) {
    url.pathname += (crossref ? '/' : '/https://doi.org/') + key.doi;
  } else {
    if (crossref) url.searchParams.set('query.bibliographic', key.title);
    else url.searchParams.set('search.title', '"' + key.title.replaceAll('"', ' ') + '"');
    url.searchParams.set(crossref ? 'rows' : 'per_page', '10');
    url.searchParams.set(
      'filter',
      crossref
        ? 'from-pub-date:' + key.year + '-01-01,until-pub-date:' + key.year + '-12-31'
        : 'publication_year:' + key.year,
    );
  }
  if (!crossref)
    url.searchParams.set('select', 'id,doi,title,publication_year,type,primary_location,is_retracted');
  return url;
}

type Metadata = {
  author?: { family?: string; given?: string }[];
  publisher?: string;
  'container-title'?: string[];
  volume?: string;
  issue?: string;
  page?: string;
  DOI?: string;
  doi?: string;
  id?: string;
  title?: string | string[];
  published?: { 'date-parts'?: number[][] };
  publication_year?: number;
  type?: string;
  subtype?: string;
  primary_location?: { source?: { type?: string } };
  'updated-by'?: { type?: string }[];
  is_retracted?: boolean;
};

function publication(work: Metadata): Publication {
  const type = work.type === 'article' ? work.primary_location?.source?.type : work.type;
  switch (type) {
    case 'journal':
    case 'journal-article':
      return 'journal';
    case 'conference':
    case 'proceedings-article':
      return 'conference';
    case 'preprint':
      return 'preprint';
    case 'posted-content':
      return work.subtype === 'preprint' ? 'preprint' : 'unknown';
    case 'book':
    case 'book-chapter':
    case 'dataset':
    case 'dissertation':
    case 'report':
    case 'other':
      return 'other';
    default:
      return 'unknown';
  }
}

function notice(record: Metadata, source: Provider): Notice {
  if (source === 'OpenAlex') {
    if (record.is_retracted === true) return 'retracted';
    return record.is_retracted === false ? 'none_reported' : 'unknown';
  }
  // "update-to" describes a notice about another work. It does not retract the notice itself.
  const updates = record['updated-by'];
  if (!Array.isArray(updates)) return 'unknown';
  if (updates.some((item) => item.type === 'retraction')) return 'retracted';
  if (updates.some((item) => ['correction', 'corrigendum', 'erratum'].includes(item.type ?? '')))
    return 'corrected';
  return updates.length ? 'unknown' : 'none_reported';
}

function parseWork(record: Metadata, source: Provider): Work {
  const raw = source === 'Crossref' ? record.DOI : record.doi;
  const doi = raw ? normalizeDoi(raw) : null;
  const id = record.id;
  const url = doi ? 'https://doi.org/' + doi : id;
  if (!url || (!doi && !/^https:\/\/openalex\.org\/W\d+$/.test(url)))
    throw new Error('Invalid work identifier');
  const title = Array.isArray(record.title) ? record.title[0] : record.title;
  const year = record.publication_year ?? record.published?.['date-parts']?.[0]?.[0];
  const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
  const authors = (record.author ?? []).map((a) => ({ family: clean(a.family), given: clean(a.given) }));
  return {
    doi,
    url,
    title: clean(title),
    year: typeof year === 'number' && Number.isInteger(year) ? year : null,
    authors: authors.every((a) => a.family && a.given) ? authors : [],
    venue: clean(record['container-title']?.[0] ?? record.publisher),
    volume: clean(record.volume),
    issue: clean(record.issue),
    pages: clean(record.page),
    publication: publication(record),
    notice: notice(record, source),
  };
}

export async function search(source: Provider, key: Key, send: Send) {
  const response = await send(endpoint(source, key), {
    signal: AbortSignal.timeout(3000),
    redirect: 'error',
  });
  const single = 'doi' in key;
  if (response.status === 404 && single) return { works: [], complete: true };
  if (!response.ok) throw new Error('Metadata service unavailable');
  const payload = await response.json();
  const value = source === 'Crossref' ? payload.message : payload;
  const rows = single ? [value] : source === 'Crossref' ? value.items : value.results;
  if (!Array.isArray(rows)) throw new Error('Invalid search response');
  const normalize = (text: string) => text.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
  const candidates = new Map<string, Work>();
  for (const row of rows) {
    const work = parseWork(row, source);
    if (
      single ? work.doi === key.doi : work.year === key.year && normalize(work.title) === normalize(key.title)
    ) {
      candidates.set(work.url, work);
    }
  }
  // Count the provider's raw page before filtering and deduplicating exact matches.
  const total = source === 'Crossref' ? value['total-results'] : payload.meta?.count;
  return { works: [...candidates.values()], complete: single || total === rows.length };
}

export type Alternative = { title: string; url: string; reason: string };

// Resolve only OpenAlex work identifiers returned for the matched record.
export async function alternatives(recordUrl: string, send: Send): Promise<Alternative[]> {
  const url = recordUrl.startsWith('https://doi.org/')
    ? endpoint('OpenAlex', { doi: normalizeDoi(recordUrl) })
    : /^https:\/\/openalex\.org\/W\d+$/.test(recordUrl)
      ? new URL('https://api.openalex.org/works/' + recordUrl.split('/').at(-1))
      : null;
  if (!url) throw new Error('Unsupported metadata identifier');
  const fields = 'id,doi,title,publication_year,type,primary_location,is_retracted';
  url.searchParams.set('select', fields + ',related_works');
  const response = await send(url, { signal: AbortSignal.timeout(3000), redirect: 'error' });
  if (!response.ok) throw new Error('Related works unavailable');
  const raw = await response.json();
  const original = parseWork(raw, 'OpenAlex');
  if (original.url !== recordUrl && raw.id !== recordUrl) throw new Error('Record mismatch');
  if (!Array.isArray(raw.related_works)) throw new Error('Missing related works');
  const ids = new Set<string>();
  for (const id of raw.related_works.slice(0, 10)) {
    if (typeof id === 'string' && /^https:\/\/openalex\.org\/W\d+$/.test(id) && id !== raw.id) ids.add(id);
  }
  if (!ids.size) return [];
  const query = new URL('https://api.openalex.org/works');
  query.searchParams.set('filter', 'openalex:' + Array.from(ids, (id) => id.split('/').at(-1)).join('|'));
  query.searchParams.set('select', fields);
  const list = await send(query, { signal: AbortSignal.timeout(3000), redirect: 'error' });
  if (!list.ok) throw new Error('Related work details unavailable');
  const rows = (await list.json()).results;
  if (!Array.isArray(rows)) throw new Error('Invalid list of works');
  const suggestions = new Map<string, Alternative>();
  for (const row of rows) {
    if (!ids.has(row.id) || row.is_retracted !== false) continue;
    const work = parseWork(row, 'OpenAlex');
    if (
      work.url === original.url ||
      work.title === original.title ||
      !work.title.trim() ||
      work.title.length > 128
    )
      continue;
    if (!Number.isInteger(original.year) || !Number.isInteger(work.year) || original.year === work.year)
      continue;
    const reason =
      'Compare los métodos y resultados de ' +
      work.year +
      ' con los de la publicación de ' +
      original.year +
      '.';
    suggestions.set(work.url, { title: work.title, url: work.url, reason });
    if (suggestions.size === 3) break;
  }
  return [...suggestions.values()];
}
