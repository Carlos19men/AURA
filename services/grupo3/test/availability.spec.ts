import { describe, expect, it } from 'vitest';
import { freeWindows, type Interval } from '../src/chronostudy/availability.js';

const clock = (h: string) => '2027-01-18T' + h + ':00-04:00';
const block = (start: string, end: string): Interval => ({ start: clock(start), end: clock(end) });
const local = new Intl.DateTimeFormat('es-VE', {
  timeZone: 'America/Caracas',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
});
const times = (gaps: Interval[]) =>
  gaps.map(({ start, end }) => [local.format(Date.parse(start)), local.format(Date.parse(end))]);

describe('CS-01 · manual availability', () => {
  const windows = [block('08:00', '11:00')];
  it('removes a class and preserves both Caracas slots across offsets', () => {
    const busy = [{ start: '2027-01-18T13:00:00Z', end: '2027-01-18T14:00:00Z' }];
    expect(times(freeWindows(windows, busy, 25))).toEqual([
      ['08:00', '09:00'],
      ['10:00', '11:00'],
    ]);
  });
  it('unions unsorted, nested, overlapping and touching blocks without mutating inputs', () => {
    const busy = [
      block('09:30', '10:35'),
      block('08:20', '09:10'),
      block('08:25', '09:00'),
      block('09:10', '09:40'),
      block('11:00', '12:00'),
    ];
    const original = structuredClone(busy);
    const available = [block('09:00', '11:00'), block('08:00', '09:30'), ...windows];
    expect(times(freeWindows(available, busy, 25))).toEqual([['10:35', '11:00']]);
    expect(busy).toEqual(original);
  });
  it('drops twenty minutes but keeps exactly twenty-five', () => {
    expect(times(freeWindows(windows, [block('08:20', '10:35')], 25))).toEqual([['10:35', '11:00']]);
  });
  it('handles empty capacity and a commitment spanning multiple windows', () => {
    expect(freeWindows(windows, [block('07:00', '12:00')], 25)).toEqual([]);
    const slots = [block('08:00', '09:00'), block('10:00', '11:00')];
    expect(times(freeWindows(slots, [block('08:30', '10:30')], 25))).toEqual([
      ['08:00', '08:30'],
      ['10:30', '11:00'],
    ]);
  });
  it('restricts time to the future before dropping short gaps', () => {
    expect(freeWindows(windows, [], 25, Date.parse(clock('10:36')))).toEqual([]);
    expect(times(freeWindows(windows, [], 25, Date.parse(clock('10:30'))))).toEqual([['10:30', '11:00']]);
  });
  it.each([
    block('10:00', '08:00'),
    block('08:00', '08:00'),
    { start: '2027-02-30T09:00:00Z', end: '2027-03-05T10:00:00Z' },
    { start: '2027-01-18T08:00:00', end: clock('09:00') },
  ])('rejects invalid windows and commitments %j', (bad) => {
    expect(() => freeWindows([bad], [], 25)).toThrow();
    expect(() => freeWindows(windows, [bad], 25)).toThrow();
  });
  it.each([0, 14, 15.5, 51, NaN])('rejects invalid minimum %s', (n) => {
    expect(() => freeWindows(windows, [], n)).toThrow();
  });
});
