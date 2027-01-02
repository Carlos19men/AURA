import { AgendaFreeWindowBounds } from '../agenda.constants.js';
import { MS_PER_DAY } from '../resource-catalog.constants.js';
import type {
  AgendaClassOccurrence,
  AgendaFreeWindow,
  ValidatedAgendaInterval,
} from './agenda.types.js';
import {
  toCaracasIsoDateString,
  toIsoDateString,
} from './resource-catalog.policy.js';

interface MinuteRange {
  start: number;
  end: number;
}

function parseLocalMinutes(isoDateTime: string): number {
  const timePart = isoDateTime.slice(11, 16);
  const [hourStr, minStr] = timePart.split(':');
  const hours = Number.parseInt(hourStr ?? '0', 10);
  const minutes = Number.parseInt(minStr ?? '0', 10);
  return hours * AgendaFreeWindowBounds.MINUTES_PER_HOUR + minutes;
}

function formatMinutes(totalMinutes: number): string {
  const hours = Math.floor(
    totalMinutes / AgendaFreeWindowBounds.MINUTES_PER_HOUR,
  );
  const minutes = totalMinutes % AgendaFreeWindowBounds.MINUTES_PER_HOUR;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function nextIsoDate(isoDate: string): string {
  const nextMs = Date.parse(`${isoDate}T00:00:00.000Z`) + MS_PER_DAY;
  return toIsoDateString(new Date(nextMs));
}

function mergeBusyRanges(ranges: MinuteRange[]): MinuteRange[] {
  if (ranges.length === 0) {
    return [];
  }
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: MinuteRange[] = [{ ...sorted[0]! }];

  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i]!;
    const last = merged[merged.length - 1]!;
    if (current.start <= last.end) {
      last.end = Math.max(last.end, current.end);
    } else {
      merged.push({ ...current });
    }
  }
  return merged;
}

function buildDayFreeWindows(
  date: string,
  busyRanges: MinuteRange[],
): AgendaFreeWindow[] {
  const merged = mergeBusyRanges(busyRanges);
  const windows: AgendaFreeWindow[] = [];
  let cursor = AgendaFreeWindowBounds.DAY_START_MINUTES;

  for (const busy of merged) {
    if (busy.start - cursor >= AgendaFreeWindowBounds.MIN_GAP_MINUTES) {
      windows.push({
        date,
        start: formatMinutes(cursor),
        end: formatMinutes(busy.start),
      });
    }
    cursor = Math.max(cursor, busy.end);
  }

  if (
    AgendaFreeWindowBounds.DAY_END_MINUTES - cursor >=
    AgendaFreeWindowBounds.MIN_GAP_MINUTES
  ) {
    windows.push({
      date,
      start: formatMinutes(cursor),
      end: formatMinutes(AgendaFreeWindowBounds.DAY_END_MINUTES),
    });
  }

  return windows;
}

/**
 * Computes daily free windows between 07:00 and 21:00 America/Caracas not
 * occupied by class occurrences, ignoring gaps shorter than 30 minutes.
 */
export function computeAgendaFreeWindows(
  interval: ValidatedAgendaInterval,
  occurrences: readonly AgendaClassOccurrence[],
): AgendaFreeWindow[] {
  const busyByDate = new Map<string, MinuteRange[]>();

  for (const occurrence of occurrences) {
    const dateKey = occurrence.startAt.slice(0, 10);
    const start = Math.max(
      AgendaFreeWindowBounds.DAY_START_MINUTES,
      parseLocalMinutes(occurrence.startAt),
    );
    const end = Math.min(
      AgendaFreeWindowBounds.DAY_END_MINUTES,
      parseLocalMinutes(occurrence.endAt),
    );
    if (end <= start) {
      continue;
    }
    const existing = busyByDate.get(dateKey);
    if (existing) {
      existing.push({ start, end });
    } else {
      busyByDate.set(dateKey, [{ start, end }]);
    }
  }

  const startDate = toCaracasIsoDateString(interval.fromDate);
  const endDate = toCaracasIsoDateString(new Date(interval.toMs - 1));
  const result: AgendaFreeWindow[] = [];
  let cursor = startDate;

  while (cursor <= endDate) {
    result.push(...buildDayFreeWindows(cursor, busyByDate.get(cursor) ?? []));
    cursor = nextIsoDate(cursor);
  }

  return result;
}
