import { expect, it, vi } from 'vitest';
import { previewTutoring, type Tutoring } from '../src/chronostudy/boomerang.js';
import { StudyPlanner, type Schedule } from '../src/chronostudy/planner.js';

const now = Date.parse('2027-01-11T06:00:00-04:00');
const at = (hour: number) => new Date(now + hour * 3600000).toISOString();
const slot = (a: number, b: number) => ({ start: at(a), end: at(b) });
const schedule: Schedule = {
  source: 'manual',
  asOf: at(0),
  periodId: 'p1',
  minimumMinutes: 25,
  windows: [slot(2, 6)],
  busy: [slot(3, 3.5)],
  assessments: [
    { topic: 'Graphs', evaluationId: 'e1', weightPercent: 20, difficulty: 3, mastery: 2, dueAt: at(12) },
  ],
};
const tutor = (state: Tutoring['sessions'][number]['state']): Tutoring => ({
  windows: [slot(1, 3), slot(4, 5.5)],
  sessions: [{ state, interval: slot(3, 4) }],
});

it.each(['scheduled', 'confirmed'] as const)(
  'subtracts a %s tutoring session once without changing the personal schedule',
  async (state) => {
    const copy = structuredClone(schedule);
    const read = vi.fn(async () => tutor(state));
    const result = await previewTutoring('student', schedule, read, now);
    expect(read).toHaveBeenCalledExactlyOnceWith('student', 'boomerang:read', { from: at(2), to: at(6) });
    expect(result.study).toEqual([slot(2, 3), slot(4, 6)]);
    expect(result.suggestions).toEqual([slot(2, 3), slot(4, 5.5)]);
    expect(schedule).toEqual(copy);
  },
);

it('ignores proposals and releases only the cancelled session at the next authorized read', async () => {
  const read = vi.fn(async () => tutor('proposed'));
  const preview = () => previewTutoring('student', schedule, read, now);
  const proposed = await preview();
  read.mockResolvedValueOnce(tutor('confirmed'));
  const confirmed = await preview();
  read.mockResolvedValueOnce(tutor('cancelled'));
  const cancelled = await preview();
  expect(proposed.study).toEqual([slot(2, 3), slot(3.5, 6)]);
  expect(cancelled).toEqual(proposed);
  expect(confirmed.study).toEqual([slot(2, 3), slot(4, 6)]);
});

it('keeps personal opportunities when G2 offers no compatible tutoring windows', async () => {
  const result = await previewTutoring('student', schedule, async () => ({ sessions: [], windows: [] }), now);
  expect(result.suggestions).toEqual([]);
  expect(result.study).toEqual([slot(2, 3), slot(3.5, 6)]);
});

it('treats denial and failure separately and leaves the manual planner available', async () => {
  await expect(previewTutoring('student', schedule, async () => null, now)).rejects.toMatchObject({
    status: 403,
  });
  await expect(
    previewTutoring(
      'student',
      schedule,
      async () => {
        throw new Error('offline');
      },
      now,
    ),
  ).rejects.toMatchObject({ status: 503 });
  expect(new StudyPlanner().create(schedule, now).free).toEqual([slot(2, 3), slot(3.5, 6)]);
});

it('respects the 14-day limit without shrinking the 31-day manual horizon', async () => {
  const read = vi.fn(async () => tutor('scheduled'));
  const longer = { ...schedule, windows: [slot(2, 2 + 15 * 24)] };
  await expect(previewTutoring('student', longer, read, now)).rejects.toMatchObject({ status: 422 });
  expect(read).not.toHaveBeenCalled();
  expect(new StudyPlanner().create(longer, now).free.length).toBeGreaterThan(0);
});

it('checks the start against the current date in Caracas and allows exactly 14 days', async () => {
  const read = vi.fn(async () => tutor('proposed'));
  const selected = { ...schedule, windows: [slot(0, 14 * 24)] };
  await expect(previewTutoring('student', selected, read, now)).resolves.toHaveProperty('study');
  const yesterday = { ...schedule, windows: [slot(-7, 1)] };
  await expect(previewTutoring('student', yesterday, read, now)).rejects.toMatchObject({ status: 422 });
  expect(read).toHaveBeenCalledTimes(1);
});
