import type { ProviderClient } from './client.js';
import type { Provider } from './source.js';
import { isYear, plain, printable, type Author, type Work } from './works.js';

const fields = 'DOI,title,original-title,subtitle,author,issued,published-print,published-online,container-title,publisher,volume,page,ISBN';
const bookTypes = ['book', 'monograph', 'edited-book', 'reference-book'];

interface Item {
  DOI?: unknown; title?: unknown[]; 'original-title'?: unknown[]; subtitle?: unknown[];
  author?: ({ family?: unknown; given?: unknown; name?: unknown } | null)[];
  issued?: Dated; 'published-print'?: Dated; 'published-online'?: Dated;
  'container-title'?: unknown[]; publisher?: unknown; volume?: unknown; page?: unknown; ISBN?: unknown[];
}
type Dated = { 'date-parts'?: unknown[][] };

function work(item: Item | null): Work[] {
  // Every work has a DOI. Without one this is not an answer, and it must not look like an absence.
  if (typeof item?.DOI !== 'string') throw new SyntaxError('Unexpected answer');
  const doi = printable(item.DOI).toLowerCase();
  const main = [...item.title ?? [], ...item['original-title'] ?? []].map(plain).filter(title => title !== null);
  // Some entries cannot be compared, such as a registered work that still has no title.
  if (!doi || !main.length) return [];
  const subtitle = plain(item.subtitle?.[0]);
  const titles = subtitle ? [...main, `${main[0]}: ${subtitle}`] : main;
  const authors = (item.author ?? []).flatMap((value): Author[] => {
    const family = plain(value?.family) ?? plain(value?.name);
    return family ? [{ family, given: plain(value?.given) ?? '' }] : [];
  });
  const years = [item.issued, item['published-print'], item['published-online']].map(date => date?.['date-parts']?.[0]?.[0]).filter(isYear);
  return [{
    id: doi, url: encodeURI(`https://doi.org/${doi}`), titles: [...new Set(titles)], authors, years: [...new Set(years)],
    container: plain(item['container-title']?.[0]) ?? plain(item.publisher),
    volume: plain(item.volume), pages: plain(item.page)?.replace(/[–—]/g, '-') ?? null, doi,
    isbns: (item.ISBN ?? []).map(isbn => String(isbn).replace(/^.*\//, '').replace(/[ -]/g, '').toUpperCase()),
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
