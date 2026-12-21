import { expect, it, vi } from 'vitest';
import { contract } from '../src/contracts.js';
import { VeritasReview } from '../src/veritas/review.js';
import { renderFindings } from '../src/veritas/report.js';

const review = new VeritasReview();
const valid = contract('veritas', 'Finding');
const draft = {
  claims: ['La retención mejoró un 40 %.'],
  citations: ['Pérez (2025). Memoria.'],
  warnings: [],
  partial: false,
};
const key = { doi: '10.5555/memory' };
const main = {
  doi: 'https://doi.org/' + key.doi,
  title: 'Memoria',
  publication_year: 2025,
  is_retracted: false,
};
const related = Array.from({ length: 7 }, (_, i) => ({
  ...main,
  id: 'https://openalex.org/W' + (i + 1),
  doi: 'https://doi.org/10.5555/comparison-' + i,
  title: 'Comparación ' + i,
  publication_year: 2017 + i,
  is_retracted: i === 0,
}));
const record = {
  message: {
    DOI: key.doi,
    title: ['Memoria'],
    type: 'journal-article',
    'updated-by': [{ type: 'correction' }],
  },
};
const send = async (url: URL) => {
  if (url.hostname === 'api.crossref.org') return Response.json(record);
  if (url.searchParams.has('filter')) return Response.json({ results: related });
  return Response.json({ ...main, related_works: related.map((work) => work.id) });
};

it('lists up to three distinct, non-retracted studies with links and comparison reasons', async () => {
  const result = await review.analyze(draft, [key], send, true);
  const finding = result.findings[0]!;
  expect(valid(finding), JSON.stringify(valid.errors)).toBe(true);
  expect(finding.alternatives).toHaveLength(3);
  expect(new Set(finding.alternatives.map((a) => a.url)).size).toBe(3);
  expect(finding.alternatives.map((a) => a.title)).not.toContain('Comparación 0');
  for (const option of finding.alternatives) {
    expect(option.url).toMatch(/^https:\/\/doi.org\//);
    expect(option.reason).toContain('2025');
    expect(option.reason).not.toMatch(/refuta|contradice/);
  }
  const text = renderFindings(result);
  expect(text).toContain('Respaldo sin determinar');
  expect(text).toContain('Corrección');
  expect(text).toContain('Crossref');
  expect(text).toContain(finding.checkedAt);
  expect(text).toContain('75/100');
  expect(text).toContain('No certifica la afirmación');
  expect(text).toContain('Comparación 1');
});

it('reports no alternatives when related evidence is absent', async () => {
  const result = await review.analyze(
    draft,
    [key],
    async (url) =>
      url.hostname === 'api.crossref.org'
        ? Response.json(record)
        : Response.json({ ...main, related_works: [] }),
    true,
  );
  expect(result.findings[0]?.alternatives).toEqual([]);
  expect(result.claims).toEqual(draft.claims);
  expect(renderFindings(result)).toContain('Respaldo sin determinar');
});

it('keeps a matched record and reports partial coverage if the optional query fails', async () => {
  const result = await review.analyze(
    draft,
    [key],
    async (url) =>
      url.hostname === 'api.crossref.org' ? Response.json(record) : new Response(null, { status: 503 }),
    true,
  );
  expect(result.findings[0]?.match).toBe('matched');
  expect(result.findings[0]?.alternatives).toEqual([]);
  expect(result.missingFields).toEqual(['findings[0].alternatives']);
  expect(result.partial).toBe(true);
});

it('submits no searches for unconfirmed metadata and refuses extra keys', async () => {
  const mock = vi.fn(send);
  const result = await review.analyze(draft, [null], mock, true);
  expect(result.partial).toBe(true);
  expect(result.findings).toHaveLength(0);
  await expect(review.analyze(draft, [key, key], mock)).rejects.toThrow();
  expect(mock).not.toHaveBeenCalled();
});

it.each([
  [[{ type: 'retraction' }], 'Retiro'],
  [[{ type: 'correction' }], 'Corrección'],
  [[], 'Sin aviso registrado'],
  [undefined, 'Estado desconocido'],
] as const)('shows a notice with its scope in the student report', async (updates, label) => {
  const result = await review.analyze(draft, [key], async () =>
    Response.json({ message: { ...record.message, 'updated-by': updates } }),
  );
  const text = renderFindings(result);
  expect(text).toContain(label);
  expect(text).toContain('Revista');
  expect(text).toContain(result.findings[0]!.checkedAt);
});
