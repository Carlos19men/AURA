import {
  AgendaErrorDetail,
  AgendaLimits,
  AgendaSourceDefaults,
  CARACAS_UTC_OFFSET,
  ISO_DATETIME_WITH_OFFSET_PATTERN,
  ISO_DATETIME_WITHOUT_OFFSET_PATTERN,
} from '../agenda.constants.js';
import { MS_PER_DAY } from '../resource-catalog.constants.js';
import { ScheduleTimeBounds } from '../syncacademia.constants.js';
import type {
  AgendaClassOccurrence,
  AgendaSource,
  PersistedActiveAcademicLoad,
  PersistedAgendaClass,
  PersistedAgendaPeriod,
  ValidatedAgendaInterval,
} from './agenda.types.js';
import { isArbitraryUrlOrUnsafeReference } from './document-reference.js';
import { isDateInNonTeachingRanges } from './google-calendar.policy.js';
import type { NonTeachingDateRange } from './google-calendar.types.js';
import {
  toCaracasIsoDateString,
  toIsoDateString,
} from './resource-catalog.policy.js';
import { ResourceValidationScope } from './syncacademia.enums.js';

/** Result of validating the `[from, to)` query interval for agenda requests. */
export type AgendaIntervalValidationResult =
  | { valid: true; interval: ValidatedAgendaInterval }
  | { valid: false; detail: string };

/** Parameters required to materialize weekly classes into concrete occurrences. */
export interface ProjectConfirmedClassesParams {
  period: PersistedAgendaPeriod;
  load: PersistedActiveAcademicLoad;
  interval: ValidatedAgendaInterval;
  nonTeachingDates?: readonly NonTeachingDateRange[];
}

/** Result of projecting confirmed weekly classes into concrete occurrences. */
export type AgendaProjectionResult =
  | { ok: true; occurrences: AgendaClassOccurrence[] }
  | { ok: false; detail: string };

type ParsedOffsetTimestamp =
  | { ok: true; date: Date; ms: number }
  | { ok: false; detail: string };

interface SortableOccurrence {
  startMs: number;
  endMs: number;
  occurrence: AgendaClassOccurrence;
}

function isValidCalendarDateParts(
  year: number,
  month: number,
  day: number,
): boolean {
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

function parseStrictOffsetDateTime(raw: string): ParsedOffsetTimestamp {
  const trimmed = raw.trim();
  if (ISO_DATETIME_WITHOUT_OFFSET_PATTERN.test(trimmed)) {
    return { ok: false, detail: AgendaErrorDetail.MISSING_TIMEZONE_OFFSET };
  }

  const match = ISO_DATETIME_WITH_OFFSET_PATTERN.exec(trimmed);
  if (!match) {
    return { ok: false, detail: AgendaErrorDetail.INVALID_DATE_TIME };
  }

  const year = Number.parseInt(match[1] ?? '', 10);
  const month = Number.parseInt(match[2] ?? '', 10);
  const day = Number.parseInt(match[3] ?? '', 10);
  const hour = Number.parseInt(match[4] ?? '', 10);
  const minute = Number.parseInt(match[5] ?? '', 10);
  const second = Number.parseInt(match[6] ?? '', 10);

  const hasValidDate = isValidCalendarDateParts(year, month, day);
  const hasValidTime =
    hour >= 0 &&
    hour <= ScheduleTimeBounds.HOURS_MAX &&
    minute >= 0 &&
    minute <= ScheduleTimeBounds.MINUTES_MAX &&
    second >= 0 &&
    second <= 59;
  if (!hasValidDate || !hasValidTime) {
    return { ok: false, detail: AgendaErrorDetail.INVALID_DATE_TIME };
  }

  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) {
    return { ok: false, detail: AgendaErrorDetail.INVALID_DATE_TIME };
  }

  return { ok: true, date: new Date(ms), ms };
}

/** Validates explicit offsets, strict order (`from < to`), and the 31-day window cap. */
export function validateAgendaInterval(
  from: string,
  to: string,
): AgendaIntervalValidationResult {
  const parsedFrom = parseStrictOffsetDateTime(from);
  if (!parsedFrom.ok) {
    return { valid: false, detail: parsedFrom.detail };
  }

  const parsedTo = parseStrictOffsetDateTime(to);
  if (!parsedTo.ok) {
    return { valid: false, detail: parsedTo.detail };
  }

  if (parsedFrom.ms >= parsedTo.ms) {
    return { valid: false, detail: AgendaErrorDetail.INVALID_INTERVAL_ORDER };
  }

  const maxSpanMs = AgendaLimits.MAX_INTERVAL_DAYS * MS_PER_DAY;
  if (parsedTo.ms - parsedFrom.ms > maxSpanMs) {
    return { valid: false, detail: AgendaErrorDetail.INTERVAL_TOO_WIDE };
  }

  return {
    valid: true,
    interval: {
      fromDate: parsedFrom.date,
      toDate: parsedTo.date,
      fromMs: parsedFrom.ms,
      toMs: parsedTo.ms,
    },
  };
}

function sanitizeDocumentId(documentId: string | null): string | null {
  if (!documentId) {
    return null;
  }
  const trimmed = documentId.trim();
  if (trimmed.length === 0 || isArbitraryUrlOrUnsafeReference(trimmed)) {
    return null;
  }
  return trimmed;
}

function buildAgendaSource(
  load: PersistedActiveAcademicLoad,
  periodStartsOn: string,
  periodEndsOn: string,
): AgendaSource {
  return {
    sourceId: load.sourceId,
    title: AgendaSourceDefaults.PERSONAL_SCHEDULE_SOURCE_TITLE,
    documentId: sanitizeDocumentId(load.sourceDocumentId),
    version: load.version,
    reviewedAt: load.confirmedAt.toISOString(),
    validFrom: periodStartsOn,
    validUntil: periodEndsOn,
    validationScope: ResourceValidationScope.PROJECT_REVIEW,
  };
}

function maxIsoDate(dates: readonly string[]): string {
  return dates.reduce((latest, current) =>
    current > latest ? current : latest,
  );
}

function minIsoDate(dates: readonly string[]): string {
  return dates.reduce((earliest, current) =>
    current < earliest ? current : earliest,
  );
}

function toIsoWeekday(isoDate: string): number {
  const utcDay = new Date(`${isoDate}T00:00:00.000Z`).getUTCDay();
  return utcDay === 0 ? ScheduleTimeBounds.MAX_ISO_WEEKDAY : utcDay;
}

function nextIsoDate(isoDate: string): string {
  const nextMs = Date.parse(`${isoDate}T00:00:00.000Z`) + MS_PER_DAY;
  return toIsoDateString(new Date(nextMs));
}

function collectClassOccurrences(params: {
  entry: PersistedAgendaClass;
  effectiveStart: string;
  effectiveEnd: string;
  interval: ValidatedAgendaInterval;
  nonTeachingDates: readonly NonTeachingDateRange[];
  source: AgendaSource;
  collected: SortableOccurrence[];
}): boolean {
  const {
    entry,
    effectiveStart,
    effectiveEnd,
    interval,
    nonTeachingDates,
    source,
    collected,
  } = params;
  let cursor = effectiveStart;

  while (cursor <= effectiveEnd) {
    const isoDay = toIsoWeekday(cursor);
    if (
      isoDay === entry.dayOfWeek &&
      !isDateInNonTeachingRanges(cursor, nonTeachingDates)
    ) {
      const startAt = `${cursor}T${entry.startLocalTime}:00${CARACAS_UTC_OFFSET}`;
      const endAt = `${cursor}T${entry.endLocalTime}:00${CARACAS_UTC_OFFSET}`;
      const startMs = Date.parse(startAt);
      const endMs = Date.parse(endAt);

      // Half-open [from, to) overlap check.
      const overlaps = startMs < interval.toMs && endMs > interval.fromMs;
      if (overlaps) {
        if (collected.length >= AgendaLimits.MAX_OCCURRENCES) {
          return false;
        }
        collected.push({
          startMs,
          endMs,
          occurrence: {
            classId: `${entry.id}:${cursor}`,
            subjectId: entry.subjectId,
            courseOfferingId: entry.courseOfferingId,
            title: entry.title,
            startAt,
            endAt,
            room: entry.room,
            teacher: entry.teacher,
            modality: entry.modality,
            source,
          },
        });
      }
    }
    cursor = nextIsoDate(cursor);
  }

  return true;
}

/**
 * Expands confirmed weekly classes into concrete America/Caracas occurrences
 * overlapping `[from, to)` and clipped to both the period and class bounds.
 */
export function projectConfirmedClassesToOccurrences(
  params: ProjectConfirmedClassesParams,
): AgendaProjectionResult {
  const { period, load, interval, nonTeachingDates = [] } = params;
  const periodStartsOn = toIsoDateString(period.startsAt);
  const periodEndsOn = toIsoDateString(period.endsAt);

  // Subtract 1 ms from exclusive `to` so an exact midnight bound does not pull the next day.
  const queryStartDate = toCaracasIsoDateString(interval.fromDate);
  const queryEndDate = toCaracasIsoDateString(new Date(interval.toMs - 1));
  const source = buildAgendaSource(load, periodStartsOn, periodEndsOn);
  const collected: SortableOccurrence[] = [];

  for (const entry of load.classes) {
    const classStartsOn = toIsoDateString(entry.startsOn);
    const classEndsOn = toIsoDateString(entry.endsOn);
    const effectiveStart = maxIsoDate([
      periodStartsOn,
      classStartsOn,
      queryStartDate,
    ]);
    const effectiveEnd = minIsoDate([periodEndsOn, classEndsOn, queryEndDate]);

    if (effectiveStart > effectiveEnd) {
      continue;
    }

    const withinCap = collectClassOccurrences({
      entry,
      effectiveStart,
      effectiveEnd,
      interval,
      nonTeachingDates,
      source,
      collected,
    });
    if (!withinCap) {
      return {
        ok: false,
        detail: AgendaErrorDetail.PROJECTION_LIMIT_EXCEEDED,
      };
    }
  }

  collected.sort((left, right) => {
    if (left.startMs !== right.startMs) {
      return left.startMs - right.startMs;
    }
    if (left.endMs !== right.endMs) {
      return left.endMs - right.endMs;
    }
    const subjectCompare = left.occurrence.subjectId.localeCompare(
      right.occurrence.subjectId,
    );
    if (subjectCompare !== 0) {
      return subjectCompare;
    }
    return left.occurrence.classId.localeCompare(right.occurrence.classId);
  });

  return {
    ok: true,
    occurrences: collected.map((entry) => entry.occurrence),
  };
}
