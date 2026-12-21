import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { contract } from '../src/contracts.js';
import { estimateMinutes } from '../src/chronostudy/allocation.js';
import { StudyPlanner, type Schedule } from '../src/chronostudy/planner.js';

const api = JSON.parse(
  readFileSync(new URL('../../../contracts/grupo3/chronostudy.openapi.json', import.meta.url), 'utf8'),
);
const sample = api.paths['/api/v1/chronostudy/planes'].post;
const input: Schedule = sample.requestBody.content['application/json'].example;
const assessment = input.assessments[0]!;
const planner = new StudyPlanner();
const plan = (schedule: Schedule) => planner.create(schedule, Date.parse(schedule.asOf));
const validPlan = contract('chronostudy', 'Plan');
const slot = (date: number, start: string, end: string) => ({
  start: '2026-12-' + date + 'T' + start + ':00-04:00',
  end: '2026-12-' + date + 'T' + end + ':00-04:00',
});

it('estimates study time from weight, difficulty and mastery', () => {
  expect(estimateMinutes(assessment, 25)).toBe(80);
  for (let d = 1; d <= 5; d++)
    for (let m = 0; m <= 5; m++) {
      const cost = (weightPercent: number, difficulty: number, mastery: number) =>
        estimateMinutes({ weightPercent, difficulty, mastery }, 25);
      expect(cost(15, d, m)).toBeLessThanOrEqual(cost(25, d, m));
      if (d > 1) expect(cost(25, d - 1, m)).toBeLessThanOrEqual(cost(25, d, m));
      if (m > 0) expect(cost(25, d, m - 1)).toBeGreaterThanOrEqual(cost(25, d, m));
    }
  expect(estimateMinutes({ weightPercent: 40, difficulty: 5, mastery: 0 }, 25)).toBe(220);
  expect(estimateMinutes({ weightPercent: 1, difficulty: 1, mastery: 5 }, 45)).toBe(45);
});

it('reproduces the contract example including the ten-minute break', () => {
  const result = plan(input);
  expect(validPlan(result), JSON.stringify(validPlan.errors)).toBe(true);
  const expected = sample.responses['201'].content['application/json'].example.data;
  expect(result.effort).toEqual(expected.effort);
  expect(result.sessions.map((x) => [Date.parse(x.interval.start), Date.parse(x.interval.end)])).toEqual([
    [Date.parse('2026-12-13T08:30:00-04:00'), Date.parse('2026-12-13T09:10:00-04:00')],
    [Date.parse('2026-12-13T09:20:00-04:00'), Date.parse('2026-12-13T10:00:00-04:00')],
  ]);
});

it('uses Monday and Wednesday even when one day alone could fit both sessions', () => {
  const result = plan({
    ...input,
    busy: [],
    windows: [slot(14, '08:00', '10:00'), slot(16, '08:00', '10:00')],
    assessments: [{ ...assessment, dueAt: '2026-12-18T12:00:00Z' }],
  });
  expect(result.sessions.map((s) => s.interval.start.slice(0, 10))).toEqual(['2026-12-14', '2026-12-16']);
});

it('does not double-book a single half hour, even with duplicate input windows', () => {
  const a = { ...assessment, weightPercent: 5, difficulty: 2, mastery: 3 };
  const window = slot(14, '08:00', '08:30');
  const result = plan({
    ...input,
    busy: [],
    windows: [window, window],
    assessments: [a, { ...a, evaluationId: 'e2' }],
  });
  expect(result.sessions).toHaveLength(1);
  expect(result.effort.map((e) => e.estimatedMinutes)).toEqual([30, 30]);
  expect(result.effort.reduce((sum, item) => sum + item.unscheduledMinutes, 0)).toBe(30);
});

it('protects the deadline and never claims capacity in the past', () => {
  const result = planner.create(
    {
      ...input,
      busy: [],
      windows: [slot(14, '08:00', '15:00')],
      assessments: [{ ...assessment, dueAt: '2026-12-14T14:00:00Z' }],
    },
    Date.parse('2026-12-14T13:00:00Z'),
  );
  expect(result.effort[0]?.unscheduledMinutes).toBe(30);
  for (const { interval } of result.sessions) {
    expect(Date.parse(interval.start)).toBeGreaterThanOrEqual(Date.parse('2026-12-14T13:00:00Z'));
    expect(Date.parse(interval.end)).toBeLessThanOrEqual(Date.parse('2026-12-14T14:00:00Z'));
  }
});

it('reports the full estimate when the day is occupied', () => {
  const result = plan({ ...input, busy: input.windows });
  expect(result.free).toEqual([]);
  expect(result.sessions).toEqual([]);
  expect(result.effort[0]?.unscheduledMinutes).toBe(80);
});

it('rejects incomplete, repeated or unapproved inputs', () => {
  for (const invalid of [
    { ...input, periodId: ' ' },
    { ...input, assessments: [assessment, assessment] },
    { ...input, assessments: [{ ...assessment, weightPercent: undefined }] },
    { ...input, assessments: [{ ...assessment, weightPercent: 12.5 }] },
    { ...input, assessments: [{ ...assessment, dueAt: input.asOf }] },
    { ...input, source: 'syncacademia' },
    { ...input, windows: [{ start: input.asOf, end: '2027-03-01T00:00:00Z' }] },
  ])
    expect(() => plan(invalid as Schedule)).toThrow();
});

it('does not abandon minutes when an earlier window fits the full short review', () => {
  const result = plan({
    ...input,
    busy: [],
    windows: [slot(14, '08:00', '09:00'), slot(15, '08:00', '08:25')],
    assessments: [{ ...assessment, weightPercent: 5, difficulty: 2, mastery: 3 }],
  });
  expect(result.effort[0]?.unscheduledMinutes).toBe(0);
});

it('reserves a break for different subjects even across touching windows', () => {
  const result = plan({
    ...input,
    busy: [],
    windows: [slot(14, '08:00', '08:30'), slot(14, '08:35', '09:10')],
    assessments: [assessment, { ...assessment, evaluationId: 'e2' }],
  });
  const intervals = result.sessions.map((s) => s.interval);
  for (let i = 1; i < intervals.length; i++) {
    expect(Date.parse(intervals[i]!.start) - Date.parse(intervals[i - 1]!.end)).toBeGreaterThanOrEqual(
      600_000,
    );
  }
});

it('reallocates missed work without repeating completed sessions', () => {
  const parent = plan(input);
  const now = Date.parse('2026-12-13T15:00:00Z');
  const schedule = {
    ...input,
    asOf: new Date(now).toISOString(),
    busy: [],
    windows: [slot(14, '08:00', '10:00')],
  };
  const revised = planner.revise(
    parent,
    { schedule, missedSessionIds: [parent.sessions[1]!.sessionId] },
    now,
  );
  expect(revised.effort[0]?.estimatedMinutes).toBe(40);
  expect(revised.sessions).toHaveLength(1);
  expect(planner.revise(parent, { schedule, missedSessionIds: [] }, now).sessions).toHaveLength(0);
  expect(parent.sessions).toHaveLength(2);
  expect(() => planner.revise(parent, { schedule, missedSessionIds: ['unknown'] }, now)).toThrow();
});

it('keeps completed credit when revising a revision before the next session', () => {
  const first = plan(input);
  const now = Date.parse('2026-12-13T15:00:00Z');
  const schedule = {
    ...input,
    asOf: new Date(now).toISOString(),
    busy: [],
    windows: [slot(14, '08:00', '10:00')],
  };
  const second = planner.revise(first, { schedule, missedSessionIds: [first.sessions[0]!.sessionId] }, now);
  const third = planner.revise(second, { schedule, missedSessionIds: [] }, now, schedule);
  expect(third.effort[0]?.estimatedMinutes).toBe(40);
});

it.each([
  [30, 50],
  [35, 45],
  [45, 35],
])('uses all 80 minutes across unequal %i and %i minute windows', (first, second) => {
  const result = plan({
    ...input,
    busy: [],
    windows: [slot(14, '08:00', '08:' + first), slot(16, '08:00', '08:' + second)],
    assessments: [{ ...assessment, dueAt: '2026-12-18T12:00:00Z' }],
  });
  expect(result.effort[0]?.unscheduledMinutes).toBe(0);
  expect(
    result.sessions.map((s) => (Date.parse(s.interval.end) - Date.parse(s.interval.start)) / 60_000),
  ).toEqual([first, second]);
});
