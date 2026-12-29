import { expect, it, vi } from 'vitest';
import { contract } from '../src/contracts.js';
import { checkReferences, type Reference } from '../src/veritas/references.js';

const validFinding = contract('veritas', 'Finding');
const doi = '10.5555/test-1';
const ref = { citation: 'Pérez (2025). Estudio. https://doi.org/' + doi, doi };
const crossref = {
  DOI: doi,
  title: ['Estudio'],
  type: 'journal-article',
  published: { 'date-parts': [[2025]] },
};
const openalex = {
  id: 'https://openalex.org/W111',
  doi: 'https://doi.org/' + doi,
  title: 'Estudio',
  type: 'article',
  primary_location: { source: { type: 'journal' } },
  publication_year: 2025,
  is_retracted: false,
};
const unavailable = () => new Response(null, { status: 503 });
const missing = () => new Response(null, { status: 404 });

it('uses only the DOI for lookup and records the source and check time', async () => {
  const fetcher = vi.fn(async (_url: URL, _init: RequestInit) => Response.json({ message: crossref }));
  const enriched = {
    ...ref,
    citation: 'Private name',
    ownerId: 'student1',
    document: 'private',
    claims: ['a claim'],
  };
  const result = await checkReferences([enriched], fetcher);
  expect(result.findings[0]).toMatchObject({
    citation: 'Private name',
    match: 'matched',
    source: 'Crossref',
    recordUrl: 'https://doi.org/' + doi,
  });
  expect(validFinding(result.findings[0]), JSON.stringify(validFinding.errors)).toBe(true);
  expect(fetcher).toHaveBeenCalledOnce();
  const [url, options] = fetcher.mock.calls[0]!;
  expect(url.href).toBe('https://api.crossref.org/works/' + doi);
  expect(options.body).toBeUndefined();
  expect(options.redirect).toBe('error');
  expect(JSON.stringify(fetcher.mock.calls)).not.toMatch(/Private name|student1|private|a claim/);
});

it('accepts only distinct, exact title and year matches in a bibliographic search', async () => {
  const title = 'Estudio de la memoria';
  const entry: Reference = { citation: 'local citation', title, year: 2025 };
  const work = { ...crossref, title: [title] };
  const fetcher = vi.fn(async (url: URL) => {
    expect(url.searchParams.get('query.bibliographic')).toBe(title);
    return Response.json({ message: { items: [work, work, { ...work, DOI: '10.5555/x' }, crossref] } });
  });
  const result = await checkReferences([entry], fetcher);
  expect(result.findings[0]).toMatchObject({ match: 'ambiguous', recordUrl: null, score: null });
  expect(fetcher).toHaveBeenCalledOnce();
});

const titleRef = { citation: 'Autor (2021). Editorial.', title: 'Editorial', year: 2021 };
const editorial = { ...crossref, title: ['Editorial'], published: { 'date-parts': [[2021]] } };
const fallback = { ...openalex, title: 'Editorial', publication_year: 2021 };

it('does not assign the only exact title on a truncated fallback page after a timeout', async () => {
  const fetcher = vi.fn(async (url: URL) => {
    if (url.hostname === 'api.crossref.org') throw new DOMException('Timeout', 'TimeoutError');
    return Response.json({ meta: { count: 246436 }, results: [fallback, openalex] });
  });
  const result = await checkReferences([titleRef], fetcher);
  expect(result.findings[0]).toMatchObject({
    match: 'unavailable',
    recordUrl: null,
    score: null,
    notice: 'unknown',
    source: 'OpenAlex',
  });
  expect(validFinding(result.findings[0])).toBe(true);
  expect(result.records).toEqual([null]);
  expect(result.missingFields).toEqual(['findings[0].recordUrl']);
  expect(result.warnings.join(' ')).toMatch(/título.*DOI/);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('accepts a unique complete title result and preserves Crossref metadata when the same DOI is confirmed', async () => {
  const fetcher = vi.fn(async (url: URL) =>
    url.hostname === 'api.crossref.org'
      ? Response.json({
          message: {
            'total-results': 120,
            items: [{ ...editorial, 'updated-by': [{ type: 'correction' }] }],
          },
        })
      : Response.json({ meta: { count: 2 }, results: [fallback, openalex] }),
  );
  const result = await checkReferences([titleRef], fetcher);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1]![0].searchParams.get('search.title')).toBe('"Editorial"');
  expect(result.findings[0]).toMatchObject({ match: 'matched', source: 'Crossref', notice: 'corrected' });
  expect(result.missingFields).toEqual([]);
});

it('keeps conflicting exact identifiers ambiguous across providers', async () => {
  const result = await checkReferences([titleRef], async (url) =>
    url.hostname === 'api.crossref.org'
      ? Response.json({ message: { 'total-results': 15, items: [editorial] } })
      : Response.json({ meta: { count: 1 }, results: [{ ...fallback, doi: '10.5555/other' }] }),
  );
  expect(result.findings[0]).toMatchObject({ match: 'ambiguous', recordUrl: null, score: null });
  expect(result.records).toEqual([null]);
});

it('does not lose a retraction reported while confirming the same work', async () => {
  const result = await checkReferences([titleRef], async (url) =>
    url.hostname === 'api.crossref.org'
      ? Response.json({ message: { 'total-results': 15, items: [editorial] } })
      : Response.json({ meta: { count: 1 }, results: [{ ...fallback, is_retracted: true }] }),
  );
  expect(result.findings[0]).toMatchObject({ match: 'matched', notice: 'retracted', source: 'OpenAlex' });
  expect(result.records[0]?.notice).toBe('retracted');
});

it('does not infer uniqueness from a missing total or lack of matches on the first page', async () => {
  const result = await checkReferences([titleRef], async (url) =>
    url.hostname === 'api.crossref.org'
      ? Response.json({ message: { items: [editorial] } })
      : Response.json({ meta: { count: 40 }, results: [openalex] }),
  );
  expect(result.findings[0]).toMatchObject({ match: 'unavailable', recordUrl: null });
  expect(result.warnings.join(' ')).toContain('DOI');
});

it('treats a search without results as unresolved', async () => {
  const result = await checkReferences([ref], async () => missing());
  expect(result.findings[0]).toMatchObject({
    match: 'not_found',
    recordUrl: null,
    notice: 'unknown',
    score: null,
  });
});

it('falls back after a provider error and checks the DOI of the returned record', async () => {
  const fetcher = vi.fn(async (url: URL) =>
    url.hostname === 'api.crossref.org' ? unavailable() : Response.json(openalex),
  );
  const result = await checkReferences([ref], fetcher);
  expect(result.findings[0]).toMatchObject({ match: 'matched', source: 'OpenAlex', score: 75 });
  expect(fetcher).toHaveBeenCalledTimes(2);
  const wrong = await checkReferences([ref], async (url) =>
    url.hostname === 'api.crossref.org'
      ? Response.json({ message: { ...crossref, DOI: '10.5555/wrong' } })
      : missing(),
  );
  expect(wrong.findings[0]?.match).not.toBe('matched');
});

it('distinguishes one unresolved provider outage from a total outage', async () => {
  const other = { citation: 'second', doi: '10.5555/test-2' };
  const result = await checkReferences([ref, other], async (url) =>
    url.pathname.endsWith(doi) ? Response.json({ message: crossref }) : unavailable(),
  );
  expect(result.findings.map((x) => x.match)).toEqual(['matched', 'unavailable']);
  expect(result.missingFields).toEqual(['findings[1].recordUrl']);
  await expect(checkReferences([other], async () => unavailable())).rejects.toMatchObject({ status: 503 });
  await expect(checkReferences([ref], async () => Response.json({}))).rejects.toMatchObject({ status: 503 });
});

it('rejects malformed keys locally and makes no requests for a citation-free paper', async () => {
  const send = vi.fn(async () => unavailable());
  for (const key of ['invalid', '10.5555/bad?name=student', '10.5555/title\nprivate']) {
    await expect(checkReferences([{ citation: 'private', doi: key }], send)).rejects.toThrow();
  }
  expect((await checkReferences([], send)).findings).toEqual([]);
  expect(send).not.toHaveBeenCalled();
});

it.each([
  ['journal-article', undefined, 'journal', 75],
  ['proceedings-article', undefined, 'conference', 60],
  ['posted-content', 'preprint', 'preprint', 35],
  ['book', undefined, 'other', 20],
  ['unknown', undefined, 'unknown', null],
] as const)('treats %s as a descriptive indicator', async (type, subtype, publication, score) => {
  const result = await checkReferences([ref], async () =>
    Response.json({ message: { ...crossref, type, subtype } }),
  );
  expect(result.findings[0]).toMatchObject({ publication, score });
  expect(result.warnings).toContain(
    'Indicador orientativo por tipo de publicación. No certifica la afirmación.',
  );
  expect(validFinding(result.findings[0])).toBe(true);
});

it.each([
  [{ 'updated-by': [{ type: 'correction' }, { type: 'retraction' }] }, 'retracted'],
  [{ 'updated-by': [{ type: 'erratum' }] }, 'corrected'],
  [{ 'updated-by': [] }, 'none_reported'],
  [{ 'update-to': [{ type: 'retraction' }] }, 'unknown'],
  [{ 'updated-by': [{ type: 'expression_of_concern' }] }, 'unknown'],
] as const)('reports notices with source and date, including missing coverage', async (data, notice) => {
  const result = await checkReferences([ref], async () =>
    Response.json({ message: { ...crossref, ...data } }),
  );
  expect(result.findings[0]).toMatchObject({ source: 'Crossref', notice });
  expect(Number.isFinite(Date.parse(result.findings[0]!.checkedAt))).toBe(true);
});

it('reports a withdrawal in the fallback provider', async () => {
  const result = await checkReferences([ref], async (url) =>
    url.hostname === 'api.crossref.org' ? unavailable() : Response.json({ ...openalex, is_retracted: true }),
  );
  expect(result.findings[0]).toMatchObject({ source: 'OpenAlex', notice: 'retracted' });
});

it('preserves partial coverage when one provider is offline and its fallback has no match', async () => {
  const other = { citation: 'second', doi: '10.5555/test-2' };
  const response = await checkReferences([ref, other], async (url) => {
    if (url.pathname.endsWith(doi)) return Response.json({ message: crossref });
    return url.hostname === 'api.crossref.org' ? unavailable() : missing();
  });
  expect(response.findings.map((item) => item.match)).toEqual(['matched', 'unavailable']);
  expect(response.missingFields).toEqual(['findings[1].recordUrl']);
});
