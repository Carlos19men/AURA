import type { WorkCache } from './cache.js';
import { ProviderClient } from './client.js';
import { Crossref, crossrefLimits } from './crossref.js';
import { OpenAlex } from './openalex.js';
import { CachedSource } from './source.js';

export interface LookupSettings { mailto: string | undefined; openAlexKey: string | undefined }

/** One instance per process, because each provider limits all our calls together. */
export function connect({ mailto, openAlexKey }: LookupSettings, cache: WorkCache, transport: typeof fetch = fetch) {
  return {
    crossref: new CachedSource(new Crossref(new ProviderClient('crossref', crossrefLimits(mailto), transport), mailto), cache),
    openalex: new CachedSource(new OpenAlex(new ProviderClient('openalex', { perSecond: 5, concurrency: 3, attempts: 4 }, transport), openAlexKey), cache),
  };
}
