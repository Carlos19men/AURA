import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { StudyPlanner } from '../dist/chronostudy/planner.js';
import { keyFromCitation } from '../dist/veritas/documents.js';
import { textExport } from '../dist/veritas/export.js';
import { reviewWithRefCheck } from '../dist/veritas/refcheck.js';
import { VeritasReview } from '../dist/veritas/review.js';
import { verifiedAudit } from '../test/fixtures/refcheck.ts';

const read = (file) => readFileSync(new URL(file, import.meta.url));
const spec = JSON.parse(read('../../../contracts/grupo3/chronostudy.openapi.json'));
const schedule =
  spec.paths['/api/v1/chronostudy/planes'].post.requestBody.content['application/json'].example;
const now = Date.parse(schedule.asOf);
const planner = new StudyPlanner();
const full = planner.create({ ...schedule, busy: schedule.windows }, now);
assert.equal(full.sessions.length, 0);
const plan = planner.create(schedule, now);
const time = new Intl.DateTimeFormat('es-VE', {
  timeZone: 'America/Caracas',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const times = plan.sessions.map(({ interval }) =>
  [interval.start, interval.end].map((t) => time.format(new Date(t))).join('–'),
);
assert.equal(plan.effort[0].unscheduledMinutes, 0);
console.log('Offline demo with synthetic records and a fixed clock.');
console.log('ChronoStudy · Occupied window ·', full.effort[0].unscheduledMinutes, 'minutes pending');
console.log('ChronoStudy · Available window ·', times.join(' / '), '(Caracas)');

const review = new VeritasReview();
const draft = await review.extract('txt', read('../test/fixtures/review.txt'));
const keys = draft.citations.map(keyFromCitation);
const outage = async () => new Response(null, { status: 503 });
await assert.rejects(review.analyze(draft, keys, outage), { status: 503 });
console.log('VeritasAcademia · Both providers offline · 503');
const metadata = async (url) => {
  const title = url.searchParams.get('query.bibliographic');
  const first = title === 'Memoria y práctica';
  return Response.json({
    message: {
      'total-results': 1,
      items: [
        {
          DOI: first ? '10.5555/synthetic-1' : '10.5555/synthetic-2',
          type: 'book',
          title: [title],
          author: [first ? { family: 'Pérez', given: 'Ana' } : { family: 'Díaz', given: 'Berta' }],
          published: { 'date-parts': [[first ? 2025 : 2024]] },
        },
      ],
    },
  });
};
const result = await review.analyze(draft, keys, metadata);
assert.equal(result.findings.length, 2);
assert.ok(result.findings.every((finding) => finding.match === 'matched'));
console.log(
  'VeritasAcademia · Fixture metadata ·',
  result.claims.length,
  'claim and',
  result.findings.length,
  'matches',
);
console.log(textExport(result, 'apa7').data.content.trim());

// A-03 uses G2 example data. The second work has no verified link in this audit.
const { header, page, doi, operation } = verifiedAudit();
const { ownerId, auditId, version } = header.data;
const draftId = 'offline-draft';
const timeOfCheck = Date.parse('2026-12-10T12:00:00Z');
const consent = {
  ownerId,
  draftId,
  auditId,
  version,
  operationId: operation.data.operationId,
  scope: 'refcheck:read',
  purpose: 'veritas',
  expiresAt: timeOfCheck + 60_000,
  signal: new AbortController().signal,
};
const linkedDraft = { ...draft, citations: [draft.citations[0] + ' ' + doi, draft.citations[1]] };
let requests = 0;
const linked = () =>
  reviewWithRefCheck(
    ownerId,
    draftId,
    linkedDraft,
    {
      authorize: async () => consent,
      operation: async () => operation,
      audit: async () => header,
      references: async () => page,
    },
    async (url) => {
      assert.equal(url.pathname, '/works/' + doi);
      requests++;
      return Response.json({
        message: {
          DOI: doi,
          title: ['Memoria y práctica'],
          type: 'journal-article',
          'updated-by': [{ type: 'correction' }],
        },
      });
    },
    { now: timeOfCheck },
  );
const report = await linked();
assert.equal(report.partial, true);
assert.equal(report.findings.length, 1);
assert.equal(report.findings[0].notice, 'corrected');
console.log(
  'RefCheck ·',
  report.findings.length,
  'of',
  report.citationCount,
  'citations linked · Correction reported',
);
header.data.version++;
await assert.rejects(linked(), { code: 'CONFIRM_INDEPENDENT_REVIEW' });
assert.equal(requests, 1);
console.log('RefCheck · Changed version · CONFIRM_INDEPENDENT_REVIEW');
