import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalAnalyzer } from '../../src/refcheck/analysis/analysis.js';
import { connect } from '../../src/refcheck/providers/lookups.js';
import { FakeProviders, json, maps, MemoryCache } from './providers-fake.js';

const settings = { mailto: 'equipo@example.org', openAlexKey: 'clave-sintetica', grobidUrl: undefined as string | undefined };
const later = new Date('2027-01-05T00:00:00Z');
const unavailable = { code: 'DEPENDENCY_UNAVAILABLE' };
const redes = 'Vega, A. M. (2022). Redes del Orinoco. Datos, 4, 10-18.';

let web: FakeProviders;
let cache: MemoryCache;
beforeEach(() => {
  vi.useFakeTimers({ now: later });
  web = new FakeProviders();
  cache = new MemoryCache();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function audit(rows: string[], { options = settings } = {}) {
  const { crossref, openalex, read } = connect(options, cache, web.transport);
  const analyzer = new LocalAnalyzer(() => new Date(), { crossref, openalex, sib_local: null },
    () => Promise.resolve({ search: null, dataAsOf: null, missing: 'not_configured' }), read);
  const running = analyzer.analyze(rows.map((rawText, i) => ({ id: `r${i + 1}`, position: i + 1, rawText })), 'auto', () => Promise.resolve());
  let done = false;
  const settled = running.then(() => { done = true; }, () => { done = true; });
  while (!done) await vi.advanceTimersByTimeAsync(250);
  await settled;
  return running;
}
const only = async (text: string, options = settings) => (await audit([text], { options })).results[0]!;

describe('RC-06 · Crossref', () => {
  it('identifies a work by its DOI and keeps its source, address and date', async () => {
    const result = await only(`${redes} https://doi.org/10.9999/red`);
    expect(result).toMatchObject({ status: 'verified', discrepancies: [], matchedRecord: {
      source: 'crossref', sourceRecordId: '10.9999/red', url: 'https://doi.org/10.9999/red', retrievedAt: cache.now.toISOString(),
      record: { title: 'Redes del Orinoco', authors: ['Vega, A. M.'], pages: '10-18' } } });
    expect(result.checkedSources.map(check => check.outcome)).toEqual(['matched', 'not_queried', 'not_queried']);
    expect(web.calls.map(url => url.pathname)).toEqual(['/works/10.9999%2Fred']);
    expect(web.calls[0]!.searchParams.get('mailto')).toBe('equipo@example.org');
  });

  it('finds a work without a DOI by title, authors and year, and does not ask OpenAlex', async () => {
    const result = await only(redes);
    expect(result).toMatchObject({ status: 'verified', matchedRecord: { record: { doi: '10.9999/red' } } });
    expect(web.calls).toHaveLength(1);
    expect(web.calls[0]!.searchParams.get('query.bibliographic')).toBe('Redes del Orinoco Vega 2022');
  });

  it.each([['(https://doi.org/10.9999/red).', '10.9999/red'], ['doi:10.1016/S0140-6736(05)67889-0.', '10.1016/s0140-6736(05)67889-0']])(
    'reads a DOI with or without brackets: %s', async (written, doi) => {
      expect((await only(`${redes} ${written}`)).parsed.doi).toBe(doi);
    });

  it('reports a DOI of another work and looks for the one that was cited', async () => {
    const result = await only('Núñez Peña, J. (2018). Gestión de la educación superior. Editorial Sintética. doi:10.9999/red');
    expect(result).toMatchObject({ status: 'wrong_doi', matchedRecord: { record: { doi: '10.9999/edu' } } });
    expect(result.discrepancies[0]).toMatchObject({ field: 'doi', writtenValue: '10.9999/red', officialValue: '10.9999/edu' });
  });

  it.each([
    ['accents, subtitle and print year', 'Núñez Peña, J. (2019). Gestión de la educación superior: una mirada regional. Editorial Sintética.'],
    ['ISBN-10 of the same book', 'Núñez Peña, J. (2018). Gestión de la educación superior. Editorial Sintética. ISBN 0-306-40615-2'],
  ])('accepts every valid way to cite a work: %s', async (_, text) => {
    expect(await only(text)).toMatchObject({ status: 'verified', discrepancies: [], matchedRecord: { record: { doi: '10.9999/edu' } } });
  });

  it.each([
    ['Vega, Ana María. (2022). Redes del Orinoco.', []],
    ['Vega, Ana. (2022). Redes del Orinoco.', []],
    ['Vega, A. (2022). Redes del Orinoco.', []],
    ['Vega, Andrés. (2022). Redes del Orinoco.', ['authors']],
    ['Vega, B. (2022). Redes del Orinoco.', ['authors']],
  ])('compares given names and initials: %s', async (text, fields) => {
    const result = await only(`${text} doi:10.9999/red`);
    expect(result.discrepancies.map(({ field }) => field)).toEqual(fields);
    expect(result.status).toBe(fields.length ? 'with_discrepancies' : 'verified');
  });

  it('identifies a work by its text when the author is written in full', async () => {
    expect(await only('Vega, Ana María. (2022). Redes del Orinoco.')).toMatchObject({ status: 'verified', matchProbability: 1 });
    expect(await only('Paz Ríos, Beatriz. (2020). Mapas de Caracas.')).toMatchObject({ status: 'verified', matchedRecord: { source: 'openalex' } });
  });

  it('does not take "et al." for part of the official name', async () => {
    const result = await only('Vega, A. M., et al. (2022). Redes del Orinoco. doi:10.9999/red');
    expect(result.discrepancies).toMatchObject([{ field: 'authors', officialValue: 'Vega, A. M.' }]);
  });

  it('looks up a book that only has an ISBN', async () => {
    expect(await only('ISBN 978-0-306-40615-7')).toMatchObject({ status: 'verified', matchedRecord: { record: { doi: '10.9999/edu' } } });
    expect(web.calls[0]!.searchParams.get('filter')).toContain('isbn:9780306406157,type:book');
  });
});

describe('RC-06 · OpenAlex', () => {
  it('keeps the signs of an old DOI', async () => {
    const doi = '10.9999/(sici)1097<a::aid-b>3.0.co;2-7';
    web.interrupt = url => url.hostname.includes('openalex') ? json({ results: [{ ...maps, doi: `https://doi.org/${doi}` }] }) : undefined;
    expect(await only('Paz Ríos, B. (2020). Mapas de Caracas. Cartas, 2, 5-9.')).toMatchObject({ matchedRecord: { record: { doi } } });
  });

  it('keeps an opaque work ID without presenting it as a public URI', async () => {
    web.interrupt = url => url.hostname.includes('openalex') ? json({ results: [{ ...maps, id: 'W1' }] }) : undefined;
    const citation = 'Paz Ríos, B. (2020). Mapas de Caracas. Cartas, 2, 5-9.';
    for (let i = 0; i < 2; i++) {
      expect(await only(citation)).toMatchObject({ status: 'verified', matchedRecord: { source: 'openalex', sourceRecordId: 'W1', url: null } });
    }
    expect(web.to('openalex')).toHaveLength(1);
  });

  it('answers when Crossref has nothing and understands a compound surname', async () => {
    const result = await only('Paz Ríos, B. (2020). Mapas de Caracas. Cartas, 2, 5-9.');
    expect(result).toMatchObject({ status: 'verified', discrepancies: [], matchedRecord: {
      source: 'openalex', sourceRecordId: 'W1', url: maps.id, record: { doi: '10.9999/map', authors: ['Paz Ríos, B.'] } } });
    expect(web.to('openalex')[0]!.searchParams.get('filter')).toBe('title.search:mapas de caracas');
    expect(web.to('openalex')[0]!.searchParams.get('api_key')).toBe('clave-sintetica');
  });

  it('is asked when the match in Crossref is close but not exact', async () => {
    web.interrupt = url => url.hostname.includes('openalex')
      ? json({ results: [{ ...maps, doi: null, display_name: 'Redes del Orinoco bajo', publication_year: 2022, authorships: [{ author: { display_name: 'Ana María Vega' } }] }] }) : undefined;
    const result = await only('Vega, A. M. (2022). Redes del Orinoco bajo.');
    expect(result).toMatchObject({ status: 'verified', matchedRecord: { source: 'openalex' } });
    expect(result.candidates.map(({ source }) => source)).toEqual(['openalex', 'crossref']);
  });

  it.each([['ISBN 978-0-306-40615-7', ['no_match', 'not_queried'], 1], ['Ávila, J. (2018). —', ['not_queried', 'not_queried'], 0]])(
    'does not claim a search that it cannot make: %s', async (text, outcomes, calls) => {
      web.interrupt = url => url.hostname.includes('crossref') ? json({ message: { items: [] } }) : new Response('', { status: 400 });
      expect((await only(text)).checkedSources.slice(0, 2).map(check => check.outcome)).toEqual(outcomes);
      expect(web.calls).toHaveLength(calls);
    });

  it('the written DOI wins over a work in Crossref with the same title, authors and year', async () => {
    const twin = { DOI: '10.9999/twin', title: ['Mapas de Caracas'], author: [{ family: 'Paz Ríos', given: 'Beatriz' }], issued: { 'date-parts': [[2020]] } };
    web.interrupt = url => url.hostname.includes('crossref') && url.pathname === '/works' ? json({ message: { items: [twin] } }) : undefined;
    expect(await only('Paz Ríos, B. (2020). Mapas de Caracas. doi:10.9999/map')).toMatchObject({ status: 'verified', matchedRecord: { record: { doi: '10.9999/map' } } });
  });

  it('needs both indexes to say that a work was not found', async () => {
    const result = await only('Ávila, J. (2018). Colecciones emergentes.');
    expect(result).toMatchObject({ status: 'not_found', candidates: [] });
    expect(result.checkedSources.slice(0, 2)).toEqual([{ source: 'crossref', outcome: 'no_match' }, { source: 'openalex', outcome: 'no_match' }]);
  });
});

describe('RC-06 · quotas and cache', () => {
  it('asks once for the same work, in either style, and again never while it is cached', async () => {
    const rows = [redes, redes, '[3] A. M. Vega, “Redes del Orinoco,” Datos, vol. 4, pp. 10–18, 2022.'];
    expect((await audit(rows)).results.map(r => r.status)).toEqual(['verified', 'duplicate', 'duplicate']);
    await audit(rows);
    expect(web.calls).toHaveLength(1);
  });

  it('a shortened list of authors does not hide the work from who cites them all', async () => {
    const family = ['Vega', 'Paz', 'Ríos', 'Díaz', 'León', 'Mora'];
    const item = { DOI: '10.9999/abiertas', title: ['Redes abiertas y digitales para la Venezuela actual'], author: family.map(name => ({ family: name, given: 'Ana' })), issued: { 'date-parts': [[2022]] } };
    web.interrupt = url => url.hostname.includes('crossref') ? json({ message: { items: [item] } }) : undefined;
    const rows = ['Vega, A., Paz, A., et al. (2022). Redes digitales.',
      'Vega, A., Paz, A., Ríos, A., Díaz, A., León, A., & Mora, A. (2022). Redes digitales.'];
    const alone = await only(rows[1]!);
    expect(alone).toMatchObject({ status: 'doubtful', candidates: [{ sourceRecordId: '10.9999/abiertas' }] });
    cache.saved.clear();
    expect((await only(rows[0]!)).candidates).toEqual([]);
    expect((await only(rows[1]!)).candidates).toEqual(alone.candidates);
  });

  it.each([[{ ...settings }, 3, 333], [{ ...settings, mailto: undefined as unknown as string }, 1, 1000]])(
    'stays within the limits of Crossref: %j', async (options, concurrency, gap) => {
      const starts: number[] = [];
      let active = 0;
      let most = 0;
      web.interrupt = async url => {
        if (!url.hostname.includes('crossref')) return json({ results: [] });
        starts.push(Date.now());
        most = Math.max(most, ++active);
        await new Promise(resolve => setTimeout(resolve, 1500));
        active--;
        return json({ message: { items: [] } });
      };
      await audit(Array.from({ length: 9 }, (_, i) => `Autor, A. (2020). Obra distinta ${i}.`), { options });
      expect(starts).toHaveLength(9);
      expect(most).toBe(concurrency);
      expect(Math.min(...starts.slice(1).map((at, i) => at - starts[i]!))).toBeGreaterThanOrEqual(gap);
    });

  it('waits as long as the provider asks after a 429', async () => {
    web.interrupt = () => web.calls.length === 1 ? new Response('', { status: 429, headers: { 'retry-after': '7' } }) : undefined;
    const before = Date.now();
    expect(await only(redes)).toMatchObject({ status: 'verified' });
    expect(web.calls).toHaveLength(2);
    expect(Date.now() - before).toBeGreaterThanOrEqual(7000);
  });
});

describe('RC-06 · imperfect metadata', () => {
  it('does not stop an audit for an empty author or a character that cannot be saved', async () => {
    const title = 'Redes\u0000 del \ud800Orinoco';
    web.interrupt = url => url.hostname.includes('crossref')
      ? json({ message: { items: [{ DOI: '10.9999/red', title: [title], author: [null, { family: 'Vega', given: 'A. M.' }], issued: { 'date-parts': [[2022]] } }] } })
      : json({ results: [{ ...maps, authorships: [null, { author: null }] }] });
    expect(await only(redes)).toMatchObject({ status: 'verified', matchedRecord: { record: { title: 'Redes del Orinoco', authors: ['Vega, A. M.'] } } });
    expect(await only('Paz, B. (2020). Mapas de Caracas.')).toMatchObject({ candidates: [{ source: 'openalex' }] });
    expect(JSON.stringify([...cache.saved.values()])).not.toMatch(/\\u0000|\\ud800/);
  });
});

describe('RC-06 · a limit stops every call', () => {
  it('sends nothing until the time in Retry-After is over, and then keeps its pace', async () => {
    const starts: number[] = [];
    web.interrupt = url => {
      if (!url.hostname.includes('crossref')) return json({ results: [] });
      starts.push(Date.now());
      return starts.length === 1 ? new Response('', { status: 429, headers: { 'retry-after': '8' } }) : json({ message: { items: [] } });
    };
    // With an address, three calls share the limit.
    await audit(Array.from({ length: 12 }, (_, i) => `Autor, A. (2020). Obra distinta ${i}.`));
    expect(starts).toHaveLength(13);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(8000);
    expect(Math.min(...starts.slice(1).map((at, i) => at - starts[i]!))).toBeGreaterThanOrEqual(333);
  });
});

describe('RC-06 · outages never look like missing works', () => {
  const hang = (_: URL, signal: AbortSignal) => new Promise<Response>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason as Error));
  });
  it.each<[string, FakeProviders['interrupt'], number]>([
    ['a server error', () => new Response('', { status: 503 }), 4],
    ['a malformed answer', () => new Response('<html>'), 4],
    ['an answer without its list', () => json({ message: {} }), 4],
    ['an answer with no message', () => json({}), 4],
    ['a sustained timeout', hang, 4],
    ['a daily quota that returns in hours', () => new Response('', { status: 429, headers: { 'retry-after': '36000' } }), 1],
    ['a search address that no longer exists', () => new Response('', { status: 404 }), 1],
    ['a rejected request', () => new Response('', { status: 403 }), 1],
  ])('fails after bounded attempts: %s', async (_, interrupt, calls) => {
    const warn = vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    web.interrupt = interrupt;
    await expect(only(redes)).rejects.toMatchObject(unavailable);
    expect(web.calls).toHaveLength(calls);
    expect(cache.saved.size).toBe(0);
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Orinoco|example\.org|clave/);
  });

  it('fails when only the second index is down and the first has nothing', async () => {
    vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    web.interrupt = url => url.hostname.includes('openalex') ? new Response('', { status: 500 }) : undefined;
    await expect(only('Ávila, J. (2018). Colecciones emergentes.')).rejects.toMatchObject(unavailable);
  });
});

describe('RC-06 · GROBID', () => {
  const options = { ...settings, grobidUrl: 'http://grobid.test/' };
  const text = 'Vega, A. Redes del Orinoco. Datos 2022; 4: 10-18.';

  it('receives only the reference, without consolidation, and its fields are used', async () => {
    const result = await only(text, options);
    expect(web.bodies).toEqual([new URLSearchParams({ citations: text, consolidateCitations: '0' }).toString()]);
    expect(result.rawText).toBe(text);
    expect(result.parsed).toMatchObject({ title: 'Redes del Orinoco', authors: ['Vega, A.'], year: 2022, container: 'Datos', volume: '4', pages: '10-18' });
    expect(result.matchedRecord?.record.doi).toBe('10.9999/red');
  });

  it('uses the built-in parser when GROBID is down, without waiting for every reference', async () => {
    vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    web.interrupt = url => url.hostname === 'grobid.test' ? new Response('', { status: 503 }) : undefined;
    const { results } = await audit(Array.from({ length: 40 }, () => redes), { options });
    expect(results[0]!.status).toBe('verified');
    expect(web.to('grobid').length).toBeLessThanOrEqual(12);
  });

  it('ignores a title that the student did not write', async () => {
    web.interrupt = url => url.hostname === 'grobid.test' ? new Response('@misc{-1,\n  title = {Otra cosa}\n}\n') : undefined;
    expect((await only(redes, options)).parsed.title).toBe('Redes del Orinoco');
  });
});

describe('RC-06 · second review', () => {
  it.each([
    ['https://doi.org/10.9999/red?tracking=PRIVATE-123#section', '10.9999/red'],
    ['http://dx.doi.org/10.9999%2Fred?a=PRIVATE', '10.9999/red'],
    ['https://www.doi.org/10.9999/red#PRIVATE', '10.9999/red'],
    ['https://example.org/article/10.9999/red?session=PRIVATE', '10.9999/red'],
    ['doi.org/10.9999/red?tracking=PRIVATE', '10.9999/red'],
    ['(https://doi.org/10.9999/red?tracking=PRIVATE).', '10.9999/red'],
    ['https://doi.org/10.1002/(SICI)1097-4571(199806)49:8%3C693::AID-ASI4%3E3.0.CO;2-O?a=PRIVATE', '10.1002/(sici)1097-4571(199806)49:8<693::aid-asi4>3.0.co;2-o'],
    ['https://doi.org/10.9999/100%red#PRIVATE', '10.9999/100%red'],
    // Outside a URL these characters belong to the DOI.
    ['doi:10.1002/(sici)1097-4571(199806)49:8#3c693::aid-asi4#3e3.0.co;2-o', '10.1002/(sici)1097-4571(199806)49:8#3c693::aid-asi4#3e3.0.co;2-o'],
    ['10.9999/a?b', '10.9999/a?b'],
  ])('sends only the identifier of a DOI: %s', async (written, doi) => {
    const result = await only(`${redes} ${written}`);
    expect(result.parsed.doi).toBe(doi);
    expect(result.parsed.container).toBe('Datos');
    expect(decodeURIComponent(web.calls[0]!.pathname)).toBe(`/works/${doi}`);
    expect(web.calls.map(String).join()).not.toContain('PRIVATE');
  });

  it('keeps a long quota for every audit, and asks again when it is over', async () => {
    vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    const { crossref, openalex } = connect(settings, cache, web.transport);
    const run = async (rawText: string) => {
      const analyzer = new LocalAnalyzer(() => new Date(), { crossref, openalex, sib_local: null });
      let done = false;
      const running = analyzer.analyze([{ id: 'r1', position: 1, rawText }], 'auto', () => Promise.resolve()).finally(() => { done = true; });
      running.catch(() => undefined);
      while (!done) await vi.advanceTimersByTimeAsync(250);
      return running;
    };
    web.interrupt = () => new Response('', { status: 429, headers: { 'retry-after': '36000' } });
    await expect(run(redes)).rejects.toMatchObject(unavailable);
    const before = Date.now();
    await expect(run('Núñez Peña, J. (2018). Gestión de la educación superior.')).rejects.toMatchObject(unavailable);
    expect(web.calls).toHaveLength(1);
    expect(Date.now() - before).toBeLessThan(1000);
    vi.setSystemTime(Date.now() + 36_000_000);
    web.interrupt = () => undefined;
    expect((await run(redes)).results[0]!.status).toBe('verified');
  });

  it('a long quota also stops the calls that were already waiting', async () => {
    vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    web.interrupt = () => new Response('', { status: 429, headers: { 'retry-after': '36000' } });
    const before = Date.now();
    await expect(audit(Array.from({ length: 12 }, (_, i) => `Autor, A. (2020). Obra distinta ${i}.`))).rejects.toMatchObject(unavailable);
    expect(web.calls.length).toBeLessThanOrEqual(3);
    expect(Date.now() - before).toBeLessThan(3000);
  });

  it.each([['crossref', { message: { items: [{ error: 'invalid' }] } }], ['openalex', { results: [{ error: 'invalid' }] }],
    ['crossref', { message: { items: [null] } }], ['openalex', { results: ['text'] }]])(
    'does not take a list of unknown objects from %s for an absence: %j', async (host, body) => {
      vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
      web.interrupt = url => url.hostname.includes(host) ? json(body) : undefined;
      await expect(only('Ávila, J. (2018). Colecciones emergentes.')).rejects.toMatchObject(unavailable);
      expect(web.to(host)).toHaveLength(4);
      expect([...cache.saved.keys()].filter(key => key.startsWith(host))).toEqual([]);
    });

  it.each([
    ['crossref', { issued: { 'date-parts': [['2020']] } }],
    ['crossref', { issued: { 'date-parts': [2020] } }],
    ['crossref', { 'published-print': '2020' }],
    ['crossref', { 'published-online': { 'date-parts': '2020' } }],
    ['crossref', { author: ['Ana María Vega'] }],
    ['openalex', { publication_year: '2019' }],
    ['openalex', { authorships: [{ author: 'Beatriz Paz Ríos' }] }],
    ['openalex', { biblio: '2,5-9' }],
    ['openalex', { primary_location: { source: ['Cartas'] } }],
  ] as const)('rejects malformed metadata despite a matching DOI in %s: %j', async (host, bad) => {
    vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    const item = { DOI: '10.9999/red', title: ['Redes del Orinoco'], author: [{ given: 'Ana María', family: 'Vega' }],
      issued: { 'date-parts': [[2022]] }, 'container-title': ['Datos'], volume: '4', page: '10–18' };
    const crossref = host === 'crossref';
    web.interrupt = url => url.hostname.includes(host)
      ? json(crossref ? { message: { ...item, ...bad } } : { ...maps, ...bad })
      : undefined;
    const citation = crossref ? redes + ' doi:10.9999/red' : 'Paz Ríos, B. (2020). Mapas de Caracas. Cartas, 2, 5-9. doi:10.9999/map';
    await expect(only(citation)).rejects.toMatchObject(unavailable);
    expect(web.to(host)).toHaveLength(4);
    expect([...cache.saved.keys()].filter(key => key.startsWith(host))).toEqual([]);
  });

  it('still accepts absent or null years and incomplete date parts', async () => {
    const record = { DOI: '10.9999/red', title: ['Redes del Orinoco'], issued: { 'date-parts': [[null]] },
      'published-print': { 'date-parts': [[]] }, 'published-online': null };
    web.interrupt = url => url.hostname.includes('openalex')
      ? json({ ...maps, publication_year: null })
      : url.pathname.endsWith('red') ? json({ message: record }) : undefined;
    expect((await only(redes + ' doi:10.9999/red')).matchedRecord?.record.year).toBeNull();
    expect((await only('Paz Ríos, B. (2020). Mapas de Caracas. doi:10.9999/map')).matchedRecord?.record.year).toBeNull();
  });

  // Crossref has registered works dated 2106 or 2121. One of them must not stop a whole audit.
  it('treats an impossible year as absent', async () => {
    const record = { DOI: '10.9999/red', title: ['Redes del Orinoco'], issued: { 'date-parts': [[2121]] } };
    web.interrupt = url => url.hostname.includes('openalex')
      ? json({ ...maps, publication_year: 0 })
      : url.pathname.endsWith('red') ? json({ message: record }) : undefined;
    expect((await only(redes + ' doi:10.9999/red')).matchedRecord?.record.year).toBeNull();
    expect((await only('Paz Ríos, B. (2020). Mapas de Caracas. doi:10.9999/map')).matchedRecord?.record.year).toBeNull();
  });

  it('rejects a scalar journal title instead of storing its first letter as a discrepancy', async () => {
    vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    const item = { DOI: '10.9999/red', title: ['Redes del Orinoco'], author: [{ given: 'Ana María', family: 'Vega' }],
      issued: { 'date-parts': [[2022]] }, 'container-title': 'Datos', volume: '4', page: '10–18' };
    web.interrupt = url => url.hostname.includes('crossref') ? json({ message: { items: [item] } }) : undefined;
    await expect(only(redes)).rejects.toMatchObject(unavailable);
    expect(web.to('crossref')).toHaveLength(4);
    expect([...cache.saved.keys()].filter(key => key.startsWith('crossref'))).toEqual([]);
  });

  it.each([
    ['crossref', { DOI: '  ', title: ['Fuentes del Delta'] }],
    ['crossref', { DOI: '\u0000', title: ['Fuentes del Delta'] }],
    ['crossref', { DOI: '10.9999/delta', title: 'Fuentes del Delta' }],
    ['crossref', { DOI: '10.9999/delta', title: [{ text: 'Fuentes del Delta' }] }],
    ['crossref', { DOI: '10.9999/delta', title: ['Fuentes del Delta'], 'original-title': 'Delta' }],
    ['crossref', { DOI: '10.9999/delta', title: ['Fuentes del Delta'], subtitle: 'Delta' }],
    ...[{ author: [{ family: 5 }] }, { author: [{ name: ['UCAB'] }] }, { author: [{ family: 'Vega', given: {} }] }, { author: 'Vega' }, { ISBN: '9780306406157' },
      { ISBN: [{ value: '9780306406157' }] }, { publisher: ['Datos'] }, { volume: 4 }, { page: [10, 18] }]
      .map(field => ['crossref', { DOI: '10.9999/delta', title: ['Fuentes del Delta'], ...field }] as const),
    ...[{ authorships: [{ author: { display_name: ['Ana Vega'] } }] }, { authorships: 'Ana Vega' }, { doi: 5 }, { biblio: { volume: 4 } }, { biblio: { first_page: 10 } },
      { primary_location: { source: { display_name: {} } } }]
      .map(field => ['openalex', { id: 'https://openalex.org/W7', display_name: 'Fuentes del Delta', ...field }] as const),
    ['openalex', { id: '  ', display_name: 'Fuentes del Delta' }],
    ['openalex', { id: 'https://openalex.org/', display_name: 'Fuentes del Delta' }],
    ['openalex', { id: 'https://openalex.org/W7', display_name: ['Fuentes del Delta'] }],
  ] as const)('does not accept or keep a malformed work from %s: %j', async (host, item) => {
    vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    web.interrupt = url => url.hostname.includes(host)
      ? json(host === 'crossref' ? { message: { items: [item] } } : { results: [item] })
      : json(host === 'crossref' ? { results: [] } : { message: { items: [] } });
    await expect(only('Vega, A. M. (2022). Fuentes del Delta.')).rejects.toMatchObject(unavailable);
    expect(web.to(host)).toHaveLength(4);
    expect([...cache.saved.keys()].filter(key => key.startsWith(host))).toEqual([]);
  });

  it.each([
    ['an empty list', [], []],
    ['registered works without a title', [{ DOI: '10.9999/a' }, { DOI: '10.9999/b', title: [] }, { DOI: '10.9999/c', title: null }, { DOI: '10.9999/d', title: [''] }],
      [{ id: 'https://openalex.org/W8' }, { id: 'https://openalex.org/W9', display_name: null }]],
  ])('still takes %s for an absence', async (_, items, results) => {
    web.interrupt = url => url.hostname.includes('crossref') ? json({ message: { items } }) : json({ results });
    expect((await only('Vega, A. M. (2022). Fuentes del Delta.')).status).toBe('not_found');
    expect(web.calls).toHaveLength(2);
  });

  it('keeps the valid works of a list that also has one without a title', async () => {
    web.interrupt = url => url.hostname.includes('crossref') ? json({ message: { items: [{ DOI: '10.9999/untitled' }] } })
      : json({ results: [{ id: 'https://openalex.org/W9', display_name: null }, maps] });
    expect(await only('Paz Ríos, B. (2020). Mapas de Caracas.')).toMatchObject({ status: 'verified', matchedRecord: { source: 'openalex' } });
  });

  it.each([
    ['9791090636071', '9781090636072', false],
    ['9791090636071', '1090636073', false],
    ['0306406152', '9780306406157', true],
    ['9780306406157', '0306406152', true],
    // The check digit is wrong, so it is not the same identifier.
    ['0306406153', '9780306406157', false],
  ])('compares the written ISBN %s with %s', async (written, official, same) => {
    web.interrupt = url => url.hostname.includes('crossref') ? json({ message: { items: [{ DOI: '10.9999/book', title: ['Redes del Orinoco'],
      author: [{ family: 'Vega', given: 'A. M.' }], issued: { 'date-parts': [[2022]] }, ISBN: [official] }] } }) : json({ results: [] });
    const result = await only(`Vega, A. M. (2022). Redes del Orinoco. ISBN ${written}`);
    expect(result.discrepancies.map(({ field, writtenValue, officialValue }) => [field, writtenValue, officialValue]))
      .toEqual(same ? [] : [['isbn', written, official]]);
    expect(result.status).toBe(same ? 'verified' : 'with_discrepancies');
  });

  it.each(['Mora, L.', 'Mora, A.'])('looks for the cited work when its DOI leads to another one with a similar title: %s', async cited => {
    const other = { DOI: '10.9999/bajo', title: ['Redes del Orinoco bajo'], author: [{ family: 'Mora', given: cited.slice(6) }], issued: { 'date-parts': [[2018]] } };
    web.interrupt = url => url.hostname.includes('crossref') && url.pathname === '/works' ? json({ message: { items: [other] } }) : undefined;
    const result = await only(cited + ' (2018). Redes del Orinoco bajo. doi:10.9999/red');
    expect(result).toMatchObject({ status: 'wrong_doi', matchProbability: 1, matchedRecord: { record: { doi: '10.9999/bajo' } } });
    expect(result.discrepancies).toEqual([{ field: 'doi', writtenValue: '10.9999/red', officialValue: '10.9999/bajo', source: 'crossref' }]);
  });

  it.each([
    ['only the year differs', 'Vega, A. M. (2021). Redes del Orinoco. doi:10.9999/red', ['year']],
    ['only the author differs', 'Mora, L. (2022). Redes del Orinoco. doi:10.9999/red', ['authors']],
    ['the same title with another author and year', 'Mora, L. (2018). Redes del Orinoco. doi:10.9999/red', ['authors', 'year']],
  ])('trusts the DOI when %s', async (_, text, fields) => {
    const result = await only(text);
    expect(result).toMatchObject({ status: 'with_discrepancies', matchedRecord: { record: { doi: '10.9999/red' } } });
    expect(result.discrepancies.map(({ field }) => field)).toEqual(fields);
  });
});
