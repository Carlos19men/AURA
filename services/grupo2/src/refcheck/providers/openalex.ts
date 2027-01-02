import { fold } from '../analysis/parse.js';
import type { ProviderClient } from './client.js';
import type { Provider } from './source.js';
import { objectField, printable, providerYear, text, type Work } from './works.js';

const fields = 'id,doi,display_name,publication_year,authorships,biblio,primary_location';

interface Item {
  id?: unknown; doi?: unknown; display_name?: unknown; publication_year?: unknown;
  authorships?: ({ author?: { display_name?: unknown } | null } | null)[];
  biblio?: { volume?: unknown; first_page?: unknown; last_page?: unknown } | null;
  primary_location?: { source?: { display_name?: unknown } | null } | null;
}

function work(item: Item | null): Work[] {
  // Without an identifier this is not an answer, and it must not look like an absence.
  const rawId = typeof item?.id === 'string' ? printable(item.id) : '';
  const id = rawId.replace(/^.*\//, '');
  if (!item || !id) throw new SyntaxError('Unexpected answer');
  // The provider may supply just the work ID. Only a public OpenAlex link belongs in Candidate.url.
  const url = /^https:\/\/openalex\.org\/[\w.~-]+$/i.test(rawId) ? rawId : null;
  const title = text(item.display_name);
  if (!title) return [];
  const biblio = objectField(item.biblio);
  const source = objectField(objectField(item.primary_location)?.source);
  const [first, last] = [text(biblio?.first_page), text(biblio?.last_page)];
  return [{
    id, url, titles: [title],
    authors: (item.authorships ?? []).flatMap(value => {
      const name = text(objectField(objectField(value)?.author)?.display_name);
      return name ? [{ name }] : [];
    }),
    years: providerYear(item.publication_year),
    container: text(source?.display_name), volume: text(biblio?.volume),
    pages: first && last && first !== last ? `${first}-${last}` : first,
    doi: text(item.doi) && printable(item.doi as string).replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').toLowerCase(),
    isbns: [],
  }];
}

export class OpenAlex implements Provider {
  constructor(readonly client: ProviderClient, private readonly key?: string) {}

  async byDoi(doi: string, signal: AbortSignal) {
    const item = await this.get(`works/doi:${encodeURIComponent(doi)}`, {}, signal, work);
    return item ?? [];
  }

  async byText({ title }: Parameters<Provider['byText']>[0], signal: AbortSignal) {
    // Lower case words without punctuation cannot form search operators.
    const words = fold(title).slice(0, 500);
    const items = await this.get('works', { filter: `title.search:${words}`, per_page: '5' }, signal, (body: { results?: Item[] }) => {
      if (!Array.isArray(body.results)) throw new SyntaxError('Unexpected answer');
      return body.results.flatMap(work);
    });
    return items ?? [];
  }

  private get<B, T>(path: string, query: Record<string, string>, signal: AbortSignal, pick: (body: B) => T) {
    const url = new URL(`https://api.openalex.org/${path}`);
    url.search = new URLSearchParams({ ...query, select: fields, ...this.key && { api_key: this.key } }).toString();
    return this.client.call(url, { byId: path !== 'works' }, async response => pick(await response.json() as B), signal);
  }
}
