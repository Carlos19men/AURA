import type { BibRecord } from './parse.js';

export const sources = ['crossref', 'openalex', 'sib_local'] as const;
export type Source = (typeof sources)[number];
export interface RecordHit { id: string; record: BibRecord; url?: string | null; retrievedAt?: Date }
export interface Search {
  /** Null when the source cannot search with what the entry has. */
  find(input: BibRecord, signal: AbortSignal): readonly RecordHit[] | null | Promise<readonly RecordHit[] | null>;
}
export interface Snapshot {
  search: Search | null;
  dataAsOf: string | null;
  missing: 'not_configured' | 'unavailable' | null;
}
export type Catalog = Record<Source, Search | null>;

function index(...hits: RecordHit[]): Search {
  return { find: () => hits };
}

function work(id: string, author: string, year: number, title: string, extra: Partial<BibRecord> = {}): RecordHit {
  return { id, record: {
    authors: [author], year, title, container: null, volume: null, pages: null, doi: null, isbn: null, ...extra,
  } };
}

// Synthetic records. Only the local module supplies this catalog.
export const catalog: Catalog = {
  crossref: index(
    work('10.9999/red', 'Vega, A.', 2022, 'Redes del Orinoco', { doi: '10.9999/red', container: 'Datos', volume: '4', pages: '10-18' }),
    work('10.9999/bosques', 'Díaz, M.', 2023, 'Bosques del sur', { doi: '10.9999/bosques' }),
    work('10.9999/datos-a', 'Ríos, P.', 2019, 'Datos en redes abiertas', { doi: '10.9999/datos-a' }),
  ),
  openalex: index(
    work('W-demo-1', 'Paz, B.', 2020, 'Mapas de Caracas', { doi: '10.9999/map' }),
    work('W-demo-2', 'Ríos, P.', 2019, 'Datos en redes privadas', { doi: '10.9999/datos-b' }),
  ),
  sib_local: index(work('demo-ucab-1', 'León, L.', 2017, 'Catálogo de suelos', { isbn: '9780306406157' })),
};
