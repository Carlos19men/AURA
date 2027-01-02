import { fold, parse, type BibRecord } from '../analysis/parse.js';
import type { ProviderClient } from './client.js';
import { cite, isYear, plain } from './works.js';

// GROBID writes one field per line and does not escape braces.
const field = (bibtex: string, name: string) => plain(new RegExp(`^\\s*${name} = \\{(.*)\\},?$`, 'm').exec(bibtex)?.[1]);

function author(name: string) {
  const [family = '', ...given] = name.split(',');
  return cite(family.trim(), given.join(' '));
}

const restMs = 5 * 60_000;

/** Splits one reference into fields. Falls back to the built-in parser, so an outage never stops an audit. */
export class Grobid {
  private restUntil = 0;

  constructor(private readonly client: ProviderClient, private readonly baseUrl: string) {}

  async parse(text: string, signal: AbortSignal): Promise<BibRecord> {
    const basic = parse(text);
    // After one failure the rest of the list does not wait for the same timeouts.
    if (Date.now() < this.restUntil || !(basic.title || basic.doi || basic.isbn)) return basic;
    let bibtex: string | null;
    try {
      bibtex = await this.client.call(new URL('api/processCitation', this.baseUrl), {
        method: 'POST', headers: { accept: 'application/x-bibtex' },
        // Consolidation would make GROBID send the reference to Crossref outside our limits.
        body: new URLSearchParams({ citations: text.slice(0, 4096), consolidateCitations: '0' }),
      }, response => response.text(), signal);
    } catch {
      signal.throwIfAborted();
      this.restUntil = Date.now() + restMs;
      return basic;
    }
    const title = bibtex && field(bibtex, 'title');
    // Only accept what the student wrote.
    if (!bibtex || !title || !fold(text).includes(fold(title))) return basic;
    const year = Number(field(bibtex, 'year')?.slice(0, 4));
    const authors = field(bibtex, 'author')?.split(' and ').map(author) ?? [];
    return {
      title, authors: authors.length ? authors : basic.authors, year: isYear(year) ? year : basic.year,
      container: field(bibtex, 'journal') ?? field(bibtex, 'booktitle') ?? field(bibtex, 'publisher') ?? basic.container,
      volume: field(bibtex, 'volume') ?? basic.volume, pages: field(bibtex, 'pages')?.replace(/\s*[-–—]+\s*/g, '-') ?? basic.pages,
      doi: basic.doi, isbn: basic.isbn,
    };
  }
}
