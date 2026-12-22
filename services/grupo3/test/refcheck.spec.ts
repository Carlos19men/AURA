import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { refCheckLinks, refCheckReader, reviewWithRefCheck } from '../src/veritas/refcheck.js';
import { VeritasReview } from '../src/veritas/review.js';
import { renderFindings } from '../src/veritas/report.js';
import { inspectPassage } from '../src/veritas/passage.js';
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

async function linkedDraft() {
  const context = fixture();
  const { citations, item, reader, ownerId } = context;
  const doi = '10.5555/example-spacing';
  item.matchedRecord.record.doi = doi;
  item.parsed.doi = doi;
  citations[0] = 'Private text. https://doi.org/' + doi;
  const statement = 'El repaso espaciado mejoró el recuerdo un 40 %';
  const draft = await new VeritasReview().extract(
    'txt',
    Buffer.from(statement + ' [7].\nReferencias\n[2] ' + citations[1] + '\n[7] ' + citations[0]),
  );
  const message = { DOI: doi, title: ['Study'], type: 'journal-article', 'updated-by': [] };
  const send = vi.fn<Send>(async () => Response.json({ message }));
  const analyze = () => reviewWithRefCheck(ownerId, 'selected-draft', draft, reader, send, now);
  return { ...context, doi, statement, message, send, analyze, draft };
}

it('reuses only an authorized RefCheck link and checks a passage independently of metadata', async () => {
  const { draft, statement, doi, send, analyze, consent, item } = await linkedDraft();
  const report = await analyze();
  expect(report.citationCount).toBe(2);
  expect(report.findings).toHaveLength(1);
  expect(report.partial).toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]![0].pathname).toBe('/works/' + doi);
  expect(JSON.stringify(send.mock.calls)).not.toMatch(/selected-draft|Private|recuerdo|other/);
  expect(JSON.stringify(report)).not.toContain(consent.auditId);
  expect(JSON.stringify(report)).not.toContain(item.referenceId);
  const source = vi.fn(async () => ({ doi, locator: 'p. 4', text: statement + '.' }));
  expect(await inspectPassage(draft, report, 0, source)).toEqual({
    state: 'passage_found',
    citation: 7,
    doi,
    locator: 'p. 4',
  });
  expect(renderFindings(report)).toContain('Respaldo sin determinar');
});

it('makes no metadata request on denial and discards a result if the audit version changes during lookup', async () => {
  const { reader, header, send, analyze, message } = await linkedDraft();
  reader.authorize.mockResolvedValueOnce(null);
  await expect(analyze()).rejects.toMatchObject({ status: 403 });
  expect(send).not.toHaveBeenCalled();
  send.mockImplementationOnce(async () => {
    header.data.version++;
    return Response.json({ message });
  });
  await expect(analyze()).rejects.toMatchObject({ status: 409, code: 'CONFIRM_INDEPENDENT_REVIEW' });
  expect(send).toHaveBeenCalledTimes(1);
});

it('interrupts metadata work on revocation without retrying on a second provider', async () => {
  const { task, send, analyze } = await linkedDraft();
  send.mockImplementationOnce(async (_url, init) => {
    task.abort();
    init.signal!.throwIfAborted();
    return new Response(null, { status: 404 });
  });
  await expect(analyze()).rejects.toMatchObject({ status: 403, code: 'CONFIRM_INDEPENDENT_REVIEW' });
  expect(send.mock.calls[0]![1].signal?.aborted).toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
});

it('uses only the authorized audit and pagination fields over loopback HTTP', async () => {
  const { ownerId, reader, header, consent, page, citations, doi } = fixture();
  const key = 'Bearer ' + randomUUID();
  const calls: string[] = [];
  const id = (consent.auditId = 'audit/2?x=1');
  header.data.auditId = id;
  header.data.summary.total = 2;
  header.data.summary.byStatus.verified = 2;
  const second = structuredClone(page);
  page.data.page.nextCursor = 'next&filter=2/3';
  const other = second.data.items[0];
  other.referenceId = 'different';
  other.position = 2;
  other.parsed.doi = other.matchedRecord.record.doi = '10.5555/unrelated';
  const root = '/api/v1/refcheck/auditorias/audit%2F2%3Fx%3D1';
  const first = root + '/referencias?limit=50';
  const last = first + '&cursor=next%26filter%3D2%2F3';
  const provider = createServer((req, res) => {
    calls.push(req.url!);
    if (req.method !== 'GET' || req.headers.authorization !== key) return res.writeHead(403).end();
    const value = req.url === root ? header : req.url === first ? page : req.url === last ? second : null;
    res.writeHead(value ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(value));
  });
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');
  try {
    const origin = 'http://127.0.0.1:' + (provider.address() as AddressInfo).port;
    const http = refCheckReader(reader.authorize, (path, init) =>
      fetch(new URL(path, origin), { ...init, headers: { authorization: key } }),
    );
    const links = await refCheckLinks(ownerId, 'selected-draft', citations, http, now);
    expect(links.links.map((link) => link?.doi)).toEqual([doi, undefined]);
    expect(calls).toEqual([root, first, last, root]);
    reader.authorize.mockResolvedValueOnce(null);
    await expect(refCheckLinks(ownerId, 'selected-draft', citations, http, now)).rejects.toMatchObject({
      status: 403,
    });
    expect(calls).toHaveLength(4);
  } finally {
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
});

it('stops a slow RefCheck body at three seconds and never follows redirects or reads invalid identifiers', async () => {
  vi.useFakeTimers({ now });
  try {
    const { reader, ownerId, citations, consent } = fixture();
    const get = vi.fn(async (_path: string, _init: RequestInit) => new Response(new ReadableStream()));
    const run = () => refCheckLinks(ownerId, 'draft', citations, refCheckReader(reader.authorize, get), now);
    const pending = expect(run()).rejects.toMatchObject({ status: 503, code: 'CONFIRM_INDEPENDENT_REVIEW' });
    await vi.advanceTimersByTimeAsync(3000);
    await pending;
    const init = get.mock.calls[0]![1];
    expect(init).toMatchObject({ method: 'GET', redirect: 'error', cache: 'no-store' });
    expect(init.signal?.aborted).toBe(true);
    expect(init.body).toBeUndefined();
    consent.auditId = '..';
    await expect(run()).rejects.toMatchObject({ status: 409 });
    expect(get).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('treats a DOI as repeated when it also appears in a multi-work citation', async () => {
  const { run, citations, doi } = fixture();
  citations[1] = 'Also see 10.5555/other and https://doi.org/' + doi.toUpperCase();
  await expect(run()).rejects.toMatchObject({ status: 409 });
});
