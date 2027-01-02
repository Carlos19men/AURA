import { score, scoring } from '../analysis/analysis.js';
import type { RecordHit, Search } from '../analysis/catalog.js';
import { fold, type BibRecord } from '../analysis/parse.js';
import type { WorkCache } from './cache.js';
import type { ProviderClient } from './client.js';
import { records, type Work } from './works.js';

/** What each provider knows how to ask. An empty list means that it answered and has nothing. */
export interface Provider {
  client: ProviderClient;
  byDoi(doi: string, signal: AbortSignal): Promise<Work[]>;
  byIsbn?(isbn: string, signal: AbortSignal): Promise<Work[]>;
  byText(text: { title: string; authors: string[]; year: number | null }, signal: AbortSignal): Promise<Work[]>;
}

const reaches = (threshold: number, work: Work, input: BibRecord) => records(work, input).some(record => score(input, record) >= threshold);

/** Searches one provider and asks only once for the same work. */
export class CachedSource implements Search {
  private readonly pending = new Map<string, Promise<RecordSet>>();

  constructor(private readonly provider: Provider, private readonly cache: WorkCache) {}

  get reachable() {
    return this.provider.client.reachable;
  }

  async find(input: BibRecord, signal: AbortSignal): Promise<RecordHit[] | null> {
    const { doi, isbn, title } = input;
    const sets: RecordSet[] = [];
    if (doi) {
      const set = await this.once(`doi:${doi}`, () => this.provider.byDoi(doi, signal), works => works.length > 0);
      sets.push(set);
      // The DOI can lead to another work, so the rest of the entry has to agree.
      if (set.works.some(work => reaches(scoring.verifiedThreshold, work, input))) return hits(sets, input);
    }
    // A title without letters, such as a dash, is not a search.
    if (title && fold(title)) {
      // A DOI or an ISBN must not decide which works resemble the written text.
      const text = { ...input, doi: null, isbn: null };
      // Two surnames tell works apart, and citation styles cut long lists.
      const authors = input.authors.slice(0, 2).map(name => name.split(',')[0]!.trim());
      const key = ['text', fold(title), ...authors.map(fold), input.year ?? ''].join('|');
      const resembles = (work: Work) => reaches(scoring.doubtfulThreshold, work, text);
      const { works, fetched } = await this.once(key, () => this.provider.byText({ title, authors, year: input.year }, signal), all => all.some(resembles));
      // Filtered after reading, because entries that share the search can list more authors.
      sets.push({ works: works.filter(resembles), fetched });
    } else if (isbn) {
      const { provider } = this;
      if (provider.byIsbn) sets.push(await this.once(`isbn:${isbn}`, () => provider.byIsbn!(isbn, signal), works => works.length > 0));
    }
    return sets.length ? hits(sets, input) : null;
  }

  private once(key: string, load: () => Promise<Work[]>, useful: (works: Work[]) => boolean) {
    const running = this.pending.get(key);
    if (running) return running;
    const { name } = this.provider.client;
    const lookup = (async () => await this.cache.get(name, key, useful) ?? this.cache.put(name, key, await load()))()
      .finally(() => this.pending.delete(key));
    this.pending.set(key, lookup);
    return lookup;
  }
}

type RecordSet = { works: Work[]; fetched: Date };
const hits = (sets: RecordSet[], input: BibRecord) => sets.flatMap(({ works, fetched }) =>
  works.flatMap(work => records(work, input).map(record => ({ id: work.id, url: work.url, record, retrievedAt: fetched }))));
