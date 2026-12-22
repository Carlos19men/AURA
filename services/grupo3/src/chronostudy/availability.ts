import { contract } from '../contracts.js';
import { minute, type Span } from './allocation.js';

export type Interval = { start: string; end: string };

const validInterval = contract<Interval>('chronostudy', 'Interval');

export function iso({ start, end }: Span): Interval {
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

function union(intervals: readonly Interval[]): Span[] {
  const ordered = intervals
    .map((item) => {
      if (!validInterval(item)) throw new RangeError('Expected offset timestamps');
      const start = Date.parse(item.start),
        end = Date.parse(item.end);
      if (!(start < end)) throw new RangeError('An interval must end after it starts');
      return { start, end };
    })
    .sort((a, b) => a.start - b.start);

  const merged: Span[] = [];
  for (const current of ordered) {
    const last = merged.at(-1);
    if (last && current.start <= last.end) last.end = Math.max(last.end, current.end);
    else merged.push(current);
  }
  return merged;
}

// Intersect normalized ranges before applying the minimum study duration. Even a short
// commitment can split a longer opportunity into two unusable pieces.
export function intersect(first: readonly Interval[], second: readonly Interval[]): Interval[] {
  const left = union(first),
    right = union(second);
  const result: Interval[] = [];
  let i = 0,
    j = 0;
  while (i < left.length && j < right.length) {
    const a = left[i]!,
      b = right[j]!;
    const start = Math.max(a.start, b.start),
      end = Math.min(a.end, b.end);
    if (start < end) result.push(iso({ start, end }));
    if (a.end <= b.end) i++;
    if (b.end <= a.end) j++;
  }
  return result;
}

// Treat windows and commitments as half-open intervals on the same UTC timeline.
export function freeWindows(
  windows: readonly Interval[],
  busy: readonly Interval[],
  minimumMinutes: number,
  notBefore = -Infinity,
): Interval[] {
  if (!Number.isInteger(minimumMinutes) || minimumMinutes < 15 || minimumMinutes > 50) {
    throw new RangeError('Minimum study time must be 15 to 50 minutes');
  }
  const available = union(windows),
    blocked = union(busy);
  if (available.length && available.at(-1)!.end - available[0]!.start > 31 * 1440 * minute) {
    throw new RangeError('The study horizon cannot exceed 31 days');
  }
  const result: Interval[] = [];
  const keep = (start: number, end: number) => {
    if (end - start >= minimumMinutes * minute) result.push(iso({ start, end }));
  };
  let index = 0;
  for (const window of available) {
    let start = Math.max(window.start, notBefore);
    while (index < blocked.length && blocked[index]!.end <= start) index++;
    for (let i = index; i < blocked.length && blocked[i]!.start < window.end; i++) {
      const commitment = blocked[i]!;
      keep(start, commitment.start);
      start = Math.max(start, commitment.end);
      if (start >= window.end) break;
    }
    keep(start, window.end);
  }
  return result;
}
