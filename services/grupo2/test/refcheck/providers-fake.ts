import type { Lookup, WorkCache } from '../../src/refcheck/providers/cache.js';
import type { Work } from '../../src/refcheck/providers/works.js';

// Synthetic answers with the fields that the real providers returned on 2027-01-02.
const networks = {
  DOI: '10.9999/Red', title: ['Redes del <i>Orinoco</i>'], subtitle: [], 'original-title': [],
  author: [{ given: 'Ana María', family: 'Vega' }], issued: { 'date-parts': [[2022, 3, 1]] },
  'container-title': ['Datos'], volume: '4', page: '10–18',
};
const education = {
  DOI: '10.9999/edu', title: ['Gestión de la educación superior'], subtitle: ['Una mirada regional'],
  author: [{ given: 'José', family: 'Núñez Peña' }], issued: { 'date-parts': [[2018]] }, 'published-print': { 'date-parts': [[2019, 1]] },
  publisher: 'Editorial Sintética', ISBN: ['http://id.crossref.org/isbn/9780306406157'],
};
export const maps = {
  id: 'https://openalex.org/W1', doi: 'https://doi.org/10.9999/MAP', display_name: 'Mapas de Caracas', publication_year: 2020,
  authorships: [{ author: { display_name: 'Beatriz Paz Ríos' } }], biblio: { volume: '2', first_page: '5', last_page: '9' },
  primary_location: { source: { display_name: 'Cartas' } },
};
export const redesBibtex = `@article{-1,
  author = {Vega, A},
  title = {Redes del Orinoco},
  journal = {Datos},
  date = {2022},
  year = {2022},
  pages = {10--18},
  volume = {4}
}
`;
export const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init);

/** Answers as the three providers do. `interrupt` replaces an answer to rehearse a failure. */
export class FakeProviders {
  readonly calls: URL[] = [];
  readonly bodies: string[] = [];
  interrupt: (url: URL, signal: AbortSignal) => Response | Promise<Response> | undefined = () => undefined;

  readonly transport = (async (input: URL, init: RequestInit) => {
    this.calls.push(input);
    if (init.body instanceof URLSearchParams) this.bodies.push(init.body.toString());
    return await this.interrupt(input, init.signal!) ?? this.answer(input);
  }) as typeof fetch;

  to(host: string) {
    return this.calls.filter(url => url.hostname.includes(host));
  }

  private answer(url: URL) {
    const path = decodeURIComponent(url.pathname);
    if (url.hostname === 'api.crossref.org') {
      const found = [networks, education].find(item => path === `/works/${item.DOI.toLowerCase()}`);
      if (path !== '/works') return found ? json({ message: found }) : new Response('Resource not found.', { status: 404 });
      const query = url.searchParams.get('query.bibliographic') ?? url.searchParams.get('filter') ?? '';
      return json({ message: { items: [networks, education].filter(({ title }) => query.includes(title[0]!.replace(/<.*?>/g, '').split(' ')[0]!)
        || query.includes('9780306406157') && title === education.title) } });
    }
    if (url.hostname === 'api.openalex.org') {
      if (path !== '/works') return path === '/works/doi:10.9999/map' ? json(maps) : json({ error: 'Not Found' }, { status: 404 });
      return json({ results: url.searchParams.get('filter')?.includes('mapas') ? [maps] : [] });
    }
    return new Response(redesBibtex);
  }
}

export class MemoryCache implements WorkCache {
  readonly saved = new Map<string, Lookup>();
  now = new Date('2027-01-02T12:00:00Z');

  get(source: string, key: string) {
    return Promise.resolve(this.saved.get(source + key) ?? null);
  }

  put(source: string, key: string, works: Work[]) {
    const lookup = { works, fetched: this.now };
    this.saved.set(source + key, lookup);
    return Promise.resolve(lookup);
  }
}
