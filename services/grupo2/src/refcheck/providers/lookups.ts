import type { LookupSettings } from '../../shared/config.js';
import type { WorkCache } from './cache.js';
import { ProviderClient } from './client.js';
import { Crossref, crossrefLimits } from './crossref.js';
import { Grobid } from './grobid.js';
import { OpenAlex } from './openalex.js';
import { CachedSource } from './source.js';

export const LOOKUPS = Symbol('LOOKUPS');
export type Lookups = ReturnType<typeof connect>;

/** One instance per process, because each provider limits all our calls together. */
export function connect({ mailto, openAlexKey, grobidUrl }: LookupSettings, cache: WorkCache, transport: typeof fetch = fetch) {
  const grobid = grobidUrl
    ? new Grobid(new ProviderClient('grobid', { perSecond: 20, concurrency: 4, attempts: 2 }, transport), grobidUrl) : null;
  return {
    crossref: new CachedSource(new Crossref(new ProviderClient('crossref', crossrefLimits(mailto), transport), mailto), cache),
    openalex: new CachedSource(new OpenAlex(new ProviderClient('openalex', { perSecond: 5, concurrency: 3, attempts: 4 }, transport), openAlexKey), cache),
    read: grobid ? grobid.parse.bind(grobid) : undefined,
  };
}
