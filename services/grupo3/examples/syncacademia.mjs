import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { academicReader } from '../dist/chronostudy/academic-reader.js';
import { StudyPlanner } from '../dist/chronostudy/planner.js';
import { ChangeTracker, readSnapshot } from '../dist/chronostudy/syncacademia.js';

const read = (file) =>
  JSON.parse(readFileSync(new URL('../../../contracts/' + file, import.meta.url), 'utf8'));
const api = read('grupo1/syncacademia.openapi.json');
const example = (path) =>
  api.paths['/api/v1/syncacademia/' + path].get.responses['200'].content['application/json'].example;
const agenda = example('agenda');
const detail = example('evaluaciones/{evaluationId}');
const exam = detail.data;
const { periodId, evaluationId } = exam;
const now = Date.parse(agenda.meta.generatedAt);
const input = {
  source: 'syncacademia',
  periodId,
  asOf: agenda.meta.generatedAt,
  minimumMinutes: 25,
  windows: [{ start: '2026-12-07T08:00:00-04:00', end: '2026-12-07T11:00:00-04:00' }],
  busy: [],
  assessments: [{ evaluationId, topic: 'Graphs', difficulty: 3, mastery: 2 }],
};
// The assessment falls outside the one-day agenda. Resolve it by ID.
agenda.data.evaluations = [];
const reader = () =>
  academicReader(async (path) => {
    if (path.startsWith('/api/v1/syncacademia/agenda?')) return Response.json(agenda);
    assert.equal(path, '/api/v1/syncacademia/evaluaciones/' + evaluationId);
    return Response.json(detail);
  });
const planner = new StudyPlanner();
console.log('ChronoStudy · Offline preview with synthetic G1 responses. No plan is saved.');
for (const [weight, estimate, expected] of [
  [20, null, 80],
  [12.5, null, 60],
  [0, null, 25],
  [null, null, null],
  [null, 12.5, 60],
]) {
  exam.weightPercent = weight;
  const estimates = estimate === null ? new Map() : new Map([[evaluationId, estimate]]);
  const preview = await planner.previewLinked(input, reader(), estimates, now);
  const minutes = preview.plan?.effort[0].estimatedMinutes ?? null;
  assert.equal(preview.weights[0].official, weight);
  assert.equal(minutes, expected);
  assert.deepEqual(preview.pending, expected === null ? [evaluationId] : []);
  console.log(
    'Official',
    weight ?? 'unknown',
    '· Personal',
    estimate ?? 'none',
    '·',
    minutes === null ? 'Weight needed' : minutes + ' min',
  );
}

exam.weightPercent = 20;
const before = await readSnapshot(input, reader(), now);
const tracker = new ChangeTracker();
const notice = read('grupo3/grupo3.asyncapi.json').components.messages.event_02.examples[0].payload;
notice.resourceVersion = exam.version + 1;
const ownerId = 'synthetic-student';
const mapping = { ownerId, periodId, evaluationId, resourceId: notice.resourceId, type: notice.type };
assert(tracker.invalidates(notice, mapping, now));
assert(tracker.stale(ownerId, periodId, before));
assert(!tracker.invalidates(notice, mapping, now));
exam.version++;
exam.dueAt = '2026-12-10T16:00:00-04:00';
const after = await readSnapshot(input, reader(), now);
assert(!tracker.stale(ownerId, periodId, after));
assert.notEqual(before.stamp, after.stamp);
console.log('Evaluation changed ·', before.exams[0].dueAt, '→', after.exams[0].dueAt);
console.log('Previous snapshot stale · Duplicate ignored · New confirmation required');
