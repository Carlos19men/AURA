import { ProblemException } from '../../shared/problem.js';

export interface Range { from: string; to: string }
export interface Interval { startAt: string; endAt: string }
export interface FreeBusy { busy: readonly Interval[]; readAt: string }
type Span = { start: number; end: number };

const timeZone = 'America/Caracas';
const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hourCycle: 'h23',
  hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'longOffset',
});

function local(ms: number) {
  const parts = Object.fromEntries(formatter.formatToParts(ms).map(p => [p.type, p.value]));
  const fraction = ms % 1000 ? new Date(ms).toISOString().slice(19, 23) : '';
  const date = `${parts.year!.padStart(4, '0')}-${parts.month}-${parts.day}`;
  return `${date}T${parts.hour}:${parts.minute}:${parts.second}${fraction}${parts.timeZoneName!.slice(3)}`;
}

// Reject offset-free strings and calendar dates that Date.parse silently rolls forward.
function instant(value: string) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.test(value)) return NaN;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(value.slice(0, 10)).toISOString().slice(0, 10) !== value.slice(0, 10)) return NaN;
  return ms;
}

export function validateRange(range: Range, now: Date): Span {
  const start = instant(range.from);
  const end = instant(range.to);
  if (!(start < end) || end - start > 14 * 86_400_000 || local(start).slice(0, 10) < local(now.getTime()).slice(0, 10)) {
    throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', {
      errors: [{ path: '/query', message: 'Indica un rango con zona horaria desde hoy en Caracas y de hasta 14 días.' }],
    });
  }
  return { start, end };
}

function merge(intervals: readonly Interval[], range: Span) {
  const spans: Span[] = [];
  for (const item of intervals) {
    const start = instant(item.startAt);
    const end = instant(item.endAt);
    if (!(start < end)) throw new ProblemException('DEPENDENCY_UNAVAILABLE');
    if (start < range.end && end > range.start) {
      spans.push({ start: Math.max(start, range.start), end: Math.min(end, range.end) });
    }
  }
  const merged: Span[] = [];
  for (const span of spans.sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && last.end >= span.start) last.end = Math.max(last.end, span.end);
    else merged.push(span);
  }
  return merged;
}

// Operate on [start, end). Keep each campus and online schedule independent:
// a session must fit at a single location for its entire duration.
export function calculateAvailability(range: Span, minMinutes: 45 | 60, schedules: readonly (readonly Interval[])[], reading: FreeBusy) {
  const readAt = instant(reading.readAt);
  if (!Number.isFinite(readAt) || !Array.isArray(reading.busy)) throw new ProblemException('DEPENDENCY_UNAVAILABLE');
  const blocked = merge(reading.busy, range);
  const free: Span[] = [];
  const offer = (start: number, end: number) => {
    if (end - start >= minMinutes * 60_000) free.push({ start, end });
  };
  for (const schedule of schedules) {
    let i = 0;
    for (const hours of merge(schedule, range)) {
      let start = hours.start;
      while (i < blocked.length) {
        const busy = blocked[i]!;
        if (busy.start >= hours.end) break;
        if (busy.end > start) {
          offer(start, busy.start);
          start = busy.end;
        }
        if (busy.end > hours.end) break;
        i++;
      }
      offer(start, hours.end);
    }
  }
  const windows: Interval[] = [];
  let latest = -Infinity;
  for (const slot of free.sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (slot.end <= latest) continue; // Duplicate or fully covered by another option.
    windows.push({ startAt: local(slot.start), endAt: local(slot.end) });
    latest = slot.end;
  }
  return {
    from: local(range.start), to: local(range.end), timeZone, minMinutes, windows,
    basis: { source: 'google_calendar_freebusy' as const, readAt: local(readAt) },
  };
}
