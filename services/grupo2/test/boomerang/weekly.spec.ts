import { expect, it } from 'vitest';
import { parseWeeklySchedule } from '../../src/boomerang/rounds/weekly.js';

it('BM-06 · disables an unset weekly round and accepts both ends of the ISO week', () => {
  expect(parseWeeklySchedule(undefined)).toBeNull();
  expect(parseWeeklySchedule('')).toBeNull();
  expect(parseWeeklySchedule('1@00:00')).toBe(0);
  expect(parseWeeklySchedule('3@06:30')).toBe((2 * 24 * 60 + 390) * 60_000);
  expect(parseWeeklySchedule('7@23:59')).toBe(7 * 86_400_000 - 60_000);
});

it('BM-06 · rejects ambiguous schedules and names the misconfigured variable', () => {
  for (const invalid of ['0@06:00', '8@06:00', '1@24:00', '1@23:60', '1@6:00', '1@06:0', '1@06:00Z', '1@06:00:30']) {
    expect(() => parseWeeklySchedule(invalid)).toThrow('GRUPO2_WEEKLY_ROUND');
  }
});
