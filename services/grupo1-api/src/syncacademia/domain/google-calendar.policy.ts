import { createHash } from 'node:crypto';
import {
  GOOGLE_CALENDAR_SCOPE,
  GoogleCalendarDefaults,
  GoogleCalendarHosts,
} from '../google-calendar.constants.js';
import type {
  GoogleCalendarEventInput,
  NonTeachingDateRange,
  SyncableAcademicClass,
  SyncableCanvasDeadline,
  SyncablePlanEvaluation,
} from './google-calendar.types.js';

const BASE32HEX_ALPHABET = '0123456789abcdefghijklmnopqrstuv';
const MS_PER_DAY = 86_400_000;
const MS_PER_MINUTE = 60_000;

/**
 * Converts an arbitrary seed string into a deterministic Google Calendar
 * event ID encoded in lowercase RFC 4648 base32hex (`[0-9a-v]`).
 */
export function toBase32HexId(prefix: string, seed: string): string {
  const digest = createHash('sha256').update(seed).digest();
  let bits = 0;
  let value = 0;
  let encoded = '';

  for (const byte of digest.subarray(0, 16)) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      encoded += BASE32HEX_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    encoded += BASE32HEX_ALPHABET[(value << (5 - bits)) & 31];
  }

  return `${prefix}${encoded}`;
}

/** Builds the Google OAuth2 authorization URL with minimal calendar scope. */
export function buildAuthorizationUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(GoogleCalendarHosts.AUTH_URL);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', GoogleCalendarDefaults.OAUTH_RESPONSE_TYPE);
  url.searchParams.set('scope', GOOGLE_CALENDAR_SCOPE);
  url.searchParams.set('access_type', GoogleCalendarDefaults.OAUTH_ACCESS_TYPE);
  url.searchParams.set('prompt', GoogleCalendarDefaults.OAUTH_PROMPT);
  url.searchParams.set('state', params.state);
  return url.toString();
}

function pad2(num: number): string {
  return String(num).padStart(2, '0');
}

function formatDateOnly(date: Date): string {
  return (
    `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-` +
    `${pad2(date.getUTCDate())}`
  );
}

function formatCompactUtcDate(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}` +
    `${pad2(date.getUTCDate())}T235959Z`
  );
}

function formatCompactLocalDateTime(date: Date, time: string): string {
  const [hours, minutes] = time.split(':');
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}` +
    `${pad2(date.getUTCDate())}T${hours}${minutes}00`
  );
}

function toIsoWeekday(date: Date): number {
  const day = date.getUTCDay();
  return day === 0 ? 7 : day;
}

function findFirstOccurrence(startsOn: Date, targetIsoWeekday: number): Date {
  const startIso = toIsoWeekday(startsOn);
  const deltaDays = (targetIsoWeekday - startIso + 7) % 7;
  return new Date(startsOn.getTime() + deltaDays * MS_PER_DAY);
}

/** Checks whether a YYYY-MM-DD key falls within any non-teaching date range. */
export function isDateInNonTeachingRanges(
  dateKey: string,
  nonTeachingDates: readonly NonTeachingDateRange[],
): boolean {
  return nonTeachingDates.some((range) => {
    const startKey = formatDateOnly(range.startAt);
    const endKey = formatDateOnly(range.endAt);
    return dateKey >= startKey && dateKey <= endKey;
  });
}

function collectExDates(
  firstOccurrence: Date,
  effectiveEnd: Date,
  time: string,
  nonTeachingDates: NonTeachingDateRange[],
): string[] {
  const excluded: string[] = [];
  if (nonTeachingDates.length === 0) {
    return excluded;
  }

  for (
    let cursor = firstOccurrence.getTime();
    cursor <= effectiveEnd.getTime();
    cursor += 7 * MS_PER_DAY
  ) {
    const current = new Date(cursor);
    const currentKey = formatDateOnly(current);
    if (isDateInNonTeachingRanges(currentKey, nonTeachingDates)) {
      excluded.push(formatCompactLocalDateTime(current, time));
    }
  }
  return excluded;
}

/**
 * Builds a weekly recurring Google Calendar event for a confirmed class in
 * America/Caracas, bounded by the earlier of class end and period end, and
 * excluding non-teaching academic dates via EXDATE.
 */
export function buildClassGoogleEvent(
  cls: SyncableAcademicClass,
  nonTeachingDates: NonTeachingDateRange[],
): GoogleCalendarEventInput {
  const effectiveEnd =
    cls.endsOn.getTime() < cls.periodEndsAt.getTime()
      ? cls.endsOn
      : cls.periodEndsAt;
  const firstOccurrence = findFirstOccurrence(cls.startsOn, cls.dayOfWeek);
  const dateStr = formatDateOnly(firstOccurrence);
  const timeZone = cls.timeZone || GoogleCalendarDefaults.TIME_ZONE;
  const exDates = collectExDates(
    firstOccurrence,
    effectiveEnd,
    cls.startLocalTime,
    nonTeachingDates,
  );
  const recurrence = [
    `RRULE:FREQ=WEEKLY;UNTIL=${formatCompactUtcDate(effectiveEnd)}`,
  ];
  if (exDates.length > 0) {
    recurrence.push(`EXDATE;TZID=${timeZone}:${exDates.join(',')}`);
  }

  const seed = `${cls.id}:${cls.dayOfWeek}:${cls.startLocalTime}`;
  const description = cls.teacher ? `Profesor: ${cls.teacher}` : null;

  return {
    id: toBase32HexId(GoogleCalendarDefaults.EVENT_ID_PREFIX_CLASS, seed),
    summary: cls.title,
    description,
    location: cls.room,
    start: {
      dateTime: `${dateStr}T${cls.startLocalTime}:00`,
      timeZone,
    },
    end: {
      dateTime: `${dateStr}T${cls.endLocalTime}:00`,
      timeZone,
    },
    recurrence,
  };
}

/** Builds a Google Calendar event for a Canvas assignment deadline with link. */
export function buildDeadlineGoogleEvent(
  assignment: SyncableCanvasDeadline,
): GoogleCalendarEventInput {
  const durationMs =
    GoogleCalendarDefaults.DEADLINE_DURATION_MINUTES * MS_PER_MINUTE;
  const endAt = new Date(assignment.dueAt.getTime() + durationMs);
  const seed =
    `${assignment.canvasCourseId}:${assignment.canvasAssignmentId}`;
  const descriptionParts = [`Curso: ${assignment.canvasCourseName}`];
  if (assignment.htmlUrl) {
    descriptionParts.push(`Enlace: ${assignment.htmlUrl}`);
  }

  return {
    id: toBase32HexId(GoogleCalendarDefaults.EVENT_ID_PREFIX_DEADLINE, seed),
    summary: `${assignment.title} (${assignment.canvasCourseName})`,
    description: descriptionParts.join('\n'),
    location: null,
    start: {
      dateTime: assignment.dueAt.toISOString(),
      timeZone: GoogleCalendarDefaults.TIME_ZONE,
    },
    end: {
      dateTime: endAt.toISOString(),
      timeZone: GoogleCalendarDefaults.TIME_ZONE,
    },
  };
}

function addOneDay(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return formatDateOnly(next);
}

/**
 * Builds a deterministic Google Calendar event for a confirmed plan evaluation.
 * Timed evaluations last one hour in America/Caracas; untimed ones are all-day.
 */
export function buildPlanEvaluationGoogleEvent(
  item: SyncablePlanEvaluation,
): GoogleCalendarEventInput {
  const descriptionParts = [`Course: ${item.courseName}`];
  if (item.weight !== null) {
    descriptionParts.push(`Weight: ${item.weight}%`);
  }
  const id = toBase32HexId(
    GoogleCalendarDefaults.EVENT_ID_PREFIX_EVALUATION,
    item.evaluationId,
  );
  const summary = `${item.title} (${item.courseName})`;

  if (!item.time) {
    return {
      id,
      summary,
      description: descriptionParts.join('\n'),
      location: null,
      start: { date: item.date },
      end: { date: addOneDay(item.date) },
    };
  }

  const startDate = new Date(`${item.date}T${item.time}:00-04:00`);
  const durationMs =
    GoogleCalendarDefaults.EVALUATION_DURATION_MINUTES * MS_PER_MINUTE;
  const endDate = new Date(startDate.getTime() + durationMs);

  return {
    id,
    summary,
    description: descriptionParts.join('\n'),
    location: null,
    start: {
      dateTime: startDate.toISOString(),
      timeZone: GoogleCalendarDefaults.TIME_ZONE,
    },
    end: {
      dateTime: endDate.toISOString(),
      timeZone: GoogleCalendarDefaults.TIME_ZONE,
    },
  };
}
