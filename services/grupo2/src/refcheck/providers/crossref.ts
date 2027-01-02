import type { ProviderClient } from './client.js';
import type { Provider } from './source.js';
import { objectField, printable, providerYear, text, texts, type Author, type Work } from './works.js';

const fields = 'DOI,title,original-title,subtitle,author,issued,published-print,published-online,container-title,publisher,volume,page,ISBN';
const bookTypes = ['book', 'monograph', 'edited-book', 'reference-book'];

interface Item {
  DOI?: unknown; title?: unknown; 'original-title'?: unknown; subtitle?: unknown;
  author?: ({ family?: unknown; given?: unknown; name?: unknown } | null)[];
  issued?: Dated; 'published-print'?: Dated; 'published-online'?: Dated;
  'container-title'?: unknown; publisher?: unknown; volume?: unknown; page?: unknown; ISBN?: unknown;
}
type Dated = { 'date-parts'?: unknown[][] };

function yearsOf(date: Dated | undefined) {
  const parts = objectField(date)?.['date-parts'];
  if (parts === undefined || parts === null) return [];
  if (!Array.isArray(parts) || parts.some(row => row !== null && !Array.isArray(row))) throw new SyntaxError('Unexpected answer');
  return providerYear(parts[0]?.[0]);
}

function work(item: Item | null): Work[] {
  // Every work has a DOI. Without one this is not an answer, and it must not look like an absence.
  const doi = typeof item?.DOI === 'string' ? printable(item.DOI).toLowerCase() : '';
  if (!item || !doi) throw new SyntaxError('Unexpected answer');
  const main = [...texts(item.title), ...texts(item['original-title'])];
  const [subtitle] = texts(item.subtitle);
  const [container] = texts(item['container-title']);
  // A registered work that still has no title cannot be compared.
  if (!main.length) return [];
  const titles = subtitle ? [...main, `${main[0]}: ${subtitle}`] : main;
  const authors = (item.author ?? []).flatMap((value): Author[] => {
    objectField(value);
    const family = text(value?.family) ?? text(value?.name);
    return family ? [{ family, given: text(value?.given) ?? '' }] : [];
  });
  const years = [item.issued, item['published-print'], item['published-online']].flatMap(yearsOf);
  return [{
    id: doi, url: encodeURI(`https://doi.org/${doi}`), titles: [...new Set(titles)], authors, years: [...new Set(years)],
    container: container ?? text(item.publisher),
    volume: text(item.volume), pages: text(item.page)?.replace(/[–—]/g, '-') ?? null, doi,
    isbns: texts(item.ISBN).map(isbn => isbn.replace(/^.*\//, '').replace(/[ -]/g, '').toUpperCase()),
  }];
}

/** An address gives three times the speed. Crossref writes to it before blocking a client that misbehaves. */
export const crossrefLimits = (mailto: string | undefined) => ({ ...mailto ? { perSecond: 3, concurrency: 3 } : { perSecond: 1, concurrency: 1 }, attempts: 4 });

export class Crossref implements Provider {
  constructor(readonly client: ProviderClient, private readonly mailto?: string) {}

  async byDoi(doi: string, signal: AbortSignal) {
    const item = await this.get(`works/${encodeURIComponent(doi)}`, {}, signal, work);
    return item ?? [];
  }

  byIsbn(isbn: string, signal: AbortSignal) {
    return this.list({ filter: [`isbn:${isbn}`, ...bookTypes.map(type => `type:${type}`)].join(',') }, signal);
  }

  byText({ title, authors, year }: Parameters<Provider['byText']>[0], signal: AbortSignal) {
    return this.list({ 'query.bibliographic': [title, ...authors, year].filter(Boolean).join(' ').slice(0, 500) }, signal);
  }

  private async list(query: Record<string, string>, signal: AbortSignal) {
    const items = await this.get('works', { ...query, rows: '5', select: fields }, signal, (message: { items?: Item[] }) => {
      if (!Array.isArray(message.items)) throw new SyntaxError('Unexpected answer');
      return message.items.flatMap(work);
    });
    return items ?? [];
  }

  private get<M, T>(path: string, query: Record<string, string>, signal: AbortSignal, pick: (message: M) => T) {
    const url = new URL(path, 'https://api.crossref.org/');
    url.search = new URLSearchParams({ ...query, ...this.mailto && { mailto: this.mailto } }).toString();
    return this.client.call(url, { byId: path !== 'works' }, async response => pick((await response.json() as { message: M }).message), signal);
  }
}
