import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { refCheckLinks } from '../src/veritas/refcheck.js';
import { VeritasReview } from '../src/veritas/review.js';
import { renderFindings } from '../src/veritas/report.js';
import type { Send } from '../src/veritas/providers.js';

const api = JSON.parse(
  readFileSync(new URL('../../../contracts/grupo2/refcheck.openapi.json', import.meta.url), 'utf8'),
);
const example = (suffix: string) =>
  structuredClone(
    api.paths['/api/v1/refcheck/auditorias/{auditId}' + suffix].get.responses['200'].content[
      'application/json'
    ].example,
  );
const now = Date.parse('2026-12-10T12:00:00Z');
function fixture() {
  const header = example(''),
    page = example('/referencias');
  const { auditId, version, ownerId } = header.data;
  const item = page.data.items[0];
  page.data.items = [item];
  const doi = item.matchedRecord.record.doi;
  const summary = header.data.summary;
  summary.total = 1;
  summary.byStatus = Object.fromEntries(
    Object.keys(summary.byStatus).map((key) => [key, key === 'verified' ? 1 : 0]),
  );
  summary.needsManualReview = 0;
  Object.assign(item, { status: 'verified', discrepancies: [], needsManualReview: false });
  item.parsed.year = item.matchedRecord.record.year;
  page.data.page.nextCursor = null;
  const task = new AbortController();
  const consent = { auditId, version, completed: true, expiresAt: now + 60000, signal: task.signal };
  const reader = {
    authorize: vi.fn(async () => consent as typeof consent | null),
    audit: vi.fn(async () => structuredClone(header)),
    references: vi.fn(async () => structuredClone(page)),
  };
  const citations = [
    'Private text. HTTPS://DOI.ORG/' + doi.toUpperCase() + '.',
    'Unrelated citation 10.5555/other',
  ];
  const run = () => refCheckLinks(ownerId, 'selected-draft', citations, reader, now);
  return { run, reader, header, page, task, consent, citations, item, doi, ownerId };
}

it('checks owner and version around pagination and returns only the matched identifiers and provenance', async () => {
  const { run, reader, header, page, consent, item, doi, ownerId, citations } = fixture();
  header.data.summary.total = 2;
  header.data.summary.byStatus.verified++;
  const second = structuredClone(page);
  page.data.page.nextCursor = 'page-2';
  Object.assign(second.data.items[0], { referenceId: 'other', position: 2 });
  second.data.items[0].matchedRecord.record.doi = '10.5555/another';
  second.data.items[0].parsed.doi = '10.5555/another';
  reader.references.mockResolvedValueOnce(page).mockResolvedValueOnce(second);
  const result = await run();
  expect(reader.authorize).toHaveBeenCalledWith(ownerId, 'selected-draft', 'refcheck:read');
  expect(reader.audit).toHaveBeenCalledTimes(2);
  expect(reader.references).toHaveBeenNthCalledWith(1, consent.auditId, { limit: 50 }, consent.signal);
  expect(reader.references).toHaveBeenNthCalledWith(
    2,
    consent.auditId,
    { limit: 50, cursor: 'page-2' },
    consent.signal,
  );
  expect(result).toEqual({
    auditId: consent.auditId,
    version: consent.version,
    links: [
      {
        doi,
        referenceId: item.referenceId,
        version: item.version,
        source: 'crossref',
        retrievedAt: item.matchedRecord.retrievedAt,
      },
      null,
    ],
  });
  expect(JSON.stringify(reader.references.mock.calls)).not.toMatch(/Private|selected-draft|Unrelated/);
  const send = vi.fn<Send>(async () =>
    Response.json({
      message: {
        DOI: doi,
        type: 'journal-article',
        title: ['Example'],
        'updated-by': [{ type: 'retraction' }],
      },
    }),
  );
  const resultG3 = await new VeritasReview().analyze(
    { citations, claims: ['A claim'], warnings: [], partial: false },
    result.links.map((link) => link && { doi: link.doi }),
    send,
  );
  expect(send).toHaveBeenCalledTimes(1);
  expect(resultG3.findings[0]?.notice).toBe('retracted');
  expect(resultG3.partial).toBe(true);
  expect(renderFindings(resultG3)).toContain('Respaldo sin determinar');
});

it('stops before the first read without current permission for a completed review', async () => {
  const { reader, run, consent } = fixture();
  reader.authorize.mockResolvedValueOnce(null);
  await expect(run()).rejects.toMatchObject({ status: 403 });
  consent.completed = false;
  await expect(run()).rejects.toMatchObject({ status: 409 });
  consent.completed = true;
  consent.expiresAt = now;
  await expect(run()).rejects.toMatchObject({ status: 403 });
  expect(reader.audit).not.toHaveBeenCalled();
});
it.each([
  { ownerId: 'someone-else' },
  { access: 'shared_read' },
  { auditId: 'other' },
  { version: 2 },
  { expiresAt: new Date(now).toISOString() },
])('rejects an unrelated, shared, modified or expired audit %j', async (change) => {
  const { reader, run, header } = fixture();
  Object.assign(header.data, change);
  await expect(run()).rejects.toMatchObject({ code: 'CONFIRM_INDEPENDENT_REVIEW' });
  expect(reader.references).not.toHaveBeenCalled();
});

it('ignores a 0.97 discrepancy, repeated DOI, duplicate claim to a work, and conflicting identifiers', async () => {
  const { run, item, citations, doi, page, header } = fixture();
  Object.assign(item, example('/referencias').data.items[0]);
  await expect(run()).rejects.toMatchObject({ status: 409 });
  Object.assign(item, {
    status: 'verified',
    needsManualReview: false,
    discrepancies: [],
    parsed: item.matchedRecord.record,
  });
  citations[1] = 'Duplicate ' + doi;
  await expect(run()).rejects.toMatchObject({ status: 409 });
  citations[1] = 'Not linked';
  header.data.summary.total = 2;
  page.data.items.push({ ...item, position: 2, referenceId: 'second' });
  await expect(run()).rejects.toMatchObject({ status: 409 });
  page.data.items.pop();
  header.data.summary.total = 1;
  item.parsed = { ...item.parsed, doi: '10.1234/wrong' };
  await expect(run()).rejects.toMatchObject({ status: 409 });
});

it('discards every link after revocation, a page loop, missing data, a version race or an outage', async () => {
  const { run, reader, header, page, task } = fixture();
  reader.references.mockRejectedValueOnce(new Error('private details'));
  await expect(run()).rejects.toMatchObject({ status: 503, code: 'CONFIRM_INDEPENDENT_REVIEW' });
  const changed = structuredClone(header);
  changed.data.version++;
  reader.audit.mockResolvedValueOnce(header).mockResolvedValueOnce(changed);
  await expect(run()).rejects.toMatchObject({ status: 409 });
  header.data.summary.total = 3;
  page.data.page.nextCursor = 'repeat';
  await expect(run()).rejects.toMatchObject({ status: 409 });
  page.data.page.nextCursor = null;
  await expect(run()).rejects.toMatchObject({ status: 409 });
  reader.references.mockImplementationOnce(async () => {
    task.abort();
    return page;
  });
  await expect(run()).rejects.toMatchObject({ status: 403 });
});

it('stops fetching pages if the audit expires during the first page', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(now);
    const { header, page, reader, ownerId, citations } = fixture();
    header.data.expiresAt = new Date(now + 1000).toISOString();
    header.data.summary.total = 2;
    page.data.page.nextCursor = 'next';
    reader.references.mockImplementationOnce(async () => {
      vi.setSystemTime(now + 1001);
      return page;
    });
    await expect(refCheckLinks(ownerId, 'selected-draft', citations, reader)).rejects.toMatchObject({
      status: 409,
    });
    expect(reader.references).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('rejects malformed or incomplete pages and never links a claim containing two identifiers', async () => {
  const { run, reader, citations, page, doi } = fixture();
  const malformed = structuredClone(page);
  delete malformed.data.items[0].referenceId;
  reader.references.mockResolvedValueOnce(malformed);
  await expect(run()).rejects.toMatchObject({ status: 503 });
  page.meta.completeness = 'partial';
  await expect(run()).rejects.toMatchObject({ status: 409 });
  page.meta.completeness = 'complete';
  citations[0] = doi + ' and 10.5555/other';
  await expect(run()).rejects.toMatchObject({ status: 409 });
});
