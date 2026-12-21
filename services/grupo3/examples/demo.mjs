import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { StudyPlanner } from '../dist/chronostudy/planner.js';
import { keyFromCitation } from '../dist/veritas/documents.js';
import { textExport } from '../dist/veritas/export.js';
import { VeritasReview } from '../dist/veritas/review.js';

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
console.log(
  'VeritasAcademia · Fixture metadata ·',
  result.claims.length,
  'claim and',
  result.findings.length,
  'matches',
);
console.log(textExport(result, 'apa7').data.content.trim());
