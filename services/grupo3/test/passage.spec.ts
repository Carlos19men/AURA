import { expect, it, vi } from 'vitest';
import { VeritasReview } from '../src/veritas/review.js';
import { keyFromCitation } from '../src/veritas/documents.js';
import { renderFindings, reviewWarnings } from '../src/veritas/report.js';
import { textExport } from '../src/veritas/export.js';
import { inspectPassage } from '../src/veritas/passage.js';

const review = new VeritasReview();
const doi = '10.5555/example-spacing';
const title = 'Repaso espaciado y recuerdo';
const claim = 'El repaso espaciado mejoró el recuerdo un 40 %';
const text = 'El promedio pasó de 50 a 70 respuestas correctas. ' + claim + '.';
const passage = { doi, locator: 'Resultados, p. 4', text };

async function sample(marker = '[7]', extra = '') {
  const raw =
    claim +
    ' ' +
    marker +
    '.\nReferencias\n[7] Autor (2026). ' +
    title +
    '. https://doi.org/' +
    doi +
    '\n' +
    extra;
  const draft = await review.extract('txt', Buffer.from(raw));
  const send = vi.fn(async () =>
    Response.json({ message: { DOI: doi, title: [title], type: 'journal-article', 'updated-by': [] } }),
  );
  const result = await review.analyze(draft, draft.citations.map(keyFromCitation), send);
  return { draft, result };
}

it('locates the 40% statement by its actual citation label and verified work without claiming scientific support', async () => {
  const { draft, result } = await sample();
  const before = structuredClone(result);
  const read = vi.fn(async () => passage);
  const candidate = await inspectPassage(draft, result, 0, read);
  expect((70 - 50) / 50).toBe(0.4);
  expect(candidate).toEqual({ state: 'passage_found', citation: 7, doi, locator: passage.locator });
  expect(read).toHaveBeenCalledExactlyOnceWith(doi);
  expect(result).toEqual(before);
  expect(renderFindings(result)).toContain('Respaldo sin determinar');
  expect(JSON.stringify(candidate)).not.toContain(passage.text);
});

it('distinguishes title-only metadata from a passage and leaves an unavailable source undetermined', async () => {
  const { draft, result } = await sample();
  expect(result.records[0]?.title).toBe(title);
  expect(result.findings[0]?.match).toBe('matched');
  for (const read of [
    async () => null,
    async () => {
      throw new Error('private detail');
    },
  ]) {
    await expect(inspectPassage(draft, result, 0, read)).resolves.toEqual({ state: 'undetermined' });
  }
});

it.each([
  { ...passage, doi: '10.5555/unrelated' },
  { ...passage, locator: ' ' },
  { ...passage, text: claim.replace('40', '14') + '.' },
  { ...passage, text: 'No se confirmó que ' + claim + '.' },
  { ...passage, text: 'La muestra aumentó un 40 %.' },
])('requires the same work, locator and complete sentence for case %#', async (source) => {
  const { draft, result } = await sample();
  expect(await inspectPassage(draft, result, 0, async () => source)).toEqual({ state: 'undetermined' });
});

it.each([
  ['[1]', ''],
  ['[7, 8]', ''],
  ['[7]', '[7] Otra referencia (2025). Título alternativo.'],
  ['', ''],
])('avoids passage reads for ambiguous or missing links %#', async (marker, extra) => {
  const { draft, result } = await sample(marker, extra);
  const read = vi.fn(async () => passage);
  expect(await inspectPassage(draft, result, 0, read)).toEqual({ state: 'undetermined' });
  expect(read).not.toHaveBeenCalled();
});

it('does not present retracted or corrected works as evidence for the draft', async () => {
  const { draft, result } = await sample();
  const read = vi.fn(async () => passage);
  for (const notice of ['retracted', 'corrected'] as const) {
    result.findings[0]!.notice = notice;
    expect(await inspectPassage(draft, result, 0, read)).toEqual({ state: 'undetermined' });
  }
  expect(read).not.toHaveBeenCalled();
});

it('keeps a match found only by title and publication year out of the passage lookup', async () => {
  const raw = claim + ' [7].\nReferencias\n[7] Autor, A. (2026). ' + title + '.';
  const draft = await review.extract('txt', Buffer.from(raw));
  const item = {
    DOI: doi,
    title: [title],
    published: { 'date-parts': [[2026]] },
    type: 'journal-article',
    'updated-by': [],
  };
  const result = await review.analyze(draft, draft.citations.map(keyFromCitation), async () =>
    Response.json({ message: { 'total-results': 1, items: [item] } }),
  );
  expect(result.findings[0]?.match).toBe('matched');
  expect(result.records[0]?.doi).toBe(doi);
  const read = vi.fn(async () => passage);
  expect(await inspectPassage(draft, result, 0, read)).toEqual({ state: 'undetermined' });
  expect(read).not.toHaveBeenCalled();
  expect(renderFindings(result)).toContain('Respaldo sin determinar');
});

it('rejects a repeated DOI even when the second citation was omitted from the review', async () => {
  const { draft } = await sample('[7]', '[8] Other work. ' + doi);
  const result = await review.analyze(draft, [{ doi }, null], async () =>
    Response.json({ message: { DOI: doi, title: [title], type: 'journal-article', 'updated-by': [] } }),
  );
  const read = vi.fn(async () => passage);
  expect(await inspectPassage(draft, result, 0, read)).toEqual({ state: 'undetermined' });
  expect(read).not.toHaveBeenCalled();
});

it('keeps the same human evidence check in the claim view and saved report even after locating a passage', async () => {
  const { draft, result } = await sample();
  const rule = reviewWarnings(result).find((line) => line.startsWith('Respaldo sin determinar'));
  expect(rule).toMatch(/cita.*obra.*ubicación.*pasaje.*contexto/);
  expect(rule!.length).toBeLessThanOrEqual(128);
  for (const candidate of [null, passage]) {
    await inspectPassage(draft, result, 0, async () => candidate);
    const { data, meta } = textExport(result, 'report');
    expect(meta.warnings).toContain(rule);
    expect(data.content).toContain(rule);
    expect(data.content).toContain(claim);
    expect(data.content).not.toContain(text);
    expect(data.content).not.toContain(passage.locator);
  }
});
