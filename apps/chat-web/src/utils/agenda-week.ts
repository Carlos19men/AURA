import type {
  AgendaAcademicDate,
  AgendaClassOccurrence,
  AgendaEvaluationItem,
  AgendaFreeWindow,
} from '../api/chat-api.types';

/** IANA timezone mandated for SyncAcademia schedules. */
export const CARACAS_TIME_ZONE = 'America/Caracas';

/** Fixed UTC offset for America/Caracas (no DST). */
export const CARACAS_UTC_OFFSET = '-04:00';

const SPANISH_LOCALE = 'es-VE';
const ISO_DATE_LOCALE = 'en-CA';
const MILLIS_PER_DAY = 86_400_000;
const DAYS_IN_WEEK = 7;

const NO_SCHEDULE_WARNING_CODES = new Set([
  'no_confirmed_schedule',
  'NO_CONFIRMED_SCHEDULE',
  'sin_horario_confirmado',
]);

/** Computed Monday-to-Sunday window expressed in Caracas local time. */
export interface CaracasWeekRange {
  from: string;
  to: string;
  mondayDateKey: string;
  sundayDateKey: string;
  label: string;
}

/** Group of confirmed classes, evaluations, and day notices for one Caracas calendar date. */
export interface AgendaDayGroup {
  dateKey: string;
  heading: string;
  classes: AgendaClassOccurrence[];
  evaluations: AgendaEvaluationItem[];
  freeWindows: AgendaFreeWindow[];
  nonTeachingDates: AgendaAcademicDate[];
}

function getDatePartsInCaracas(date: Date): { year: number; month: number; day: number } {
  const formatter = new Intl.DateTimeFormat(ISO_DATE_LOCALE, {
    timeZone: CARACAS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? '1970');
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? '1');
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? '1');
  return { year, month, day };
}

function formatDateKey(utcMs: number): string {
  const d = new Date(utcMs);
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortDate(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const instant = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return new Intl.DateTimeFormat(SPANISH_LOCALE, {
    timeZone: CARACAS_TIME_ZONE,
    day: 'numeric',
    month: 'short',
  }).format(instant);
}

/** Computes the Monday-to-Sunday range in America/Caracas for a given week offset. */
export function getCaracasWeekRange(
  anchorDate: Date = new Date(),
  weekOffset = 0,
): CaracasWeekRange {
  const { year, month, day } = getDatePartsInCaracas(anchorDate);
  const todayUtcMidnight = Date.UTC(year, month - 1, day);
  const isoWeekday = new Date(todayUtcMidnight).getUTCDay() || 7;
  const mondayMs =
    todayUtcMidnight -
    (isoWeekday - 1) * MILLIS_PER_DAY +
    weekOffset * DAYS_IN_WEEK * MILLIS_PER_DAY;
  const sundayMs = mondayMs + (DAYS_IN_WEEK - 1) * MILLIS_PER_DAY;

  const mondayDateKey = formatDateKey(mondayMs);
  const sundayDateKey = formatDateKey(sundayMs);

  return {
    from: `${mondayDateKey}T00:00:00${CARACAS_UTC_OFFSET}`,
    to: `${sundayDateKey}T23:59:59.999${CARACAS_UTC_OFFSET}`,
    mondayDateKey,
    sundayDateKey,
    label: `${formatShortDate(mondayDateKey)} – ${formatShortDate(sundayDateKey)}`,
  };
}

/** Formats an ISO timestamp as HH:mm strictly in America/Caracas time. */
export function formatCaracasTime(isoDateTime: string): string {
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) {
    return isoDateTime;
  }
  return new Intl.DateTimeFormat(SPANISH_LOCALE, {
    timeZone: CARACAS_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed);
}

/** Returns the YYYY-MM-DD calendar date key for an ISO timestamp in America/Caracas. */
export function getCaracasDateKey(isoDateTime: string): string {
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) {
    return isoDateTime.slice(0, 10);
  }
  const { year, month, day } = getDatePartsInCaracas(parsed);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Formats a YYYY-MM-DD key as a Spanish weekday and date heading in America/Caracas. */
export function formatCaracasDayHeading(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const instant = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const raw = new Intl.DateTimeFormat(SPANISH_LOCALE, {
    timeZone: CARACAS_TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(instant);
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Formats an ISO timestamp as date and time in America/Caracas. */
export function formatCaracasDateTime(isoDateTime: string): string {
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) {
    return isoDateTime;
  }
  return new Intl.DateTimeFormat(SPANISH_LOCALE, {
    timeZone: CARACAS_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed);
}

/** Formats free windows as comma-separated HH:mm-HH:mm ranges. */
export function formatFreeWindows(windows: readonly AgendaFreeWindow[]): string {
  return windows.map((window) => `${window.start}-${window.end}`).join(', ');
}

function createEmptyDayBucket() {
  return {
    classes: [] as AgendaClassOccurrence[],
    evaluations: [] as AgendaEvaluationItem[],
    freeWindows: [] as AgendaFreeWindow[],
    nonTeachingDates: [] as AgendaAcademicDate[],
  };
}

function addNonTeachingDateToGroups(
  groups: Map<string, ReturnType<typeof createEmptyDayBucket>>,
  item: AgendaAcademicDate,
): void {
  const startKey = getCaracasDateKey(item.startAt);
  const endKey = getCaracasDateKey(item.endAt);
  const [startYear, startMonth, startDay] = startKey.split('-').map(Number);
  const [endYear, endMonth, endDay] = endKey.split('-').map(Number);
  const endMs = Date.UTC(endYear, endMonth - 1, endDay);
  for (let ms = Date.UTC(startYear, startMonth - 1, startDay); ms <= endMs; ms += MILLIS_PER_DAY) {
    const key = formatDateKey(ms);
    const bucket = groups.get(key) ?? createEmptyDayBucket();
    bucket.nonTeachingDates.push(item);
    groups.set(key, bucket);
  }
}

/** Sorts confirmed classes, evaluations, free windows, and non-teaching dates by Caracas date. */
export function groupClassesByCaracasDay(
  classes: readonly AgendaClassOccurrence[],
  evaluations: readonly AgendaEvaluationItem[] = [],
  freeWindows: readonly AgendaFreeWindow[] = [],
  academicDates: readonly AgendaAcademicDate[] = [],
): AgendaDayGroup[] {
  const sortedClasses = [...classes].sort((a, b) => {
    const startDiff = Date.parse(a.startAt) - Date.parse(b.startAt);
    if (startDiff !== 0) {
      return startDiff;
    }
    const endDiff = Date.parse(a.endAt) - Date.parse(b.endAt);
    if (endDiff !== 0) {
      return endDiff;
    }
    return a.title.localeCompare(b.title);
  });

  const groups = new Map<string, ReturnType<typeof createEmptyDayBucket>>();
  for (const item of sortedClasses) {
    const key = getCaracasDateKey(item.startAt);
    const bucket = groups.get(key) ?? createEmptyDayBucket();
    bucket.classes.push(item);
    groups.set(key, bucket);
  }

  const sortedEvaluations = [...evaluations]
    .filter((item) => typeof item.dueAt === 'string' && item.dueAt.trim().length > 0)
    .sort((a, b) => Date.parse(a.dueAt ?? '') - Date.parse(b.dueAt ?? ''));

  for (const evaluation of sortedEvaluations) {
    const key = getCaracasDateKey(evaluation.dueAt ?? '');
    const bucket = groups.get(key) ?? createEmptyDayBucket();
    bucket.evaluations.push(evaluation);
    groups.set(key, bucket);
  }

  for (const dateItem of academicDates) {
    if (dateItem.nonTeaching) {
      addNonTeachingDateToGroups(groups, dateItem);
    }
  }

  if (classes.length > 0) {
    const sortedWindows = [...freeWindows].sort((a, b) => a.start.localeCompare(b.start));
    for (const window of sortedWindows) {
      const bucket = groups.get(window.date) ?? createEmptyDayBucket();
      bucket.freeWindows.push(window);
      groups.set(window.date, bucket);
    }
  }

  return Array.from(groups.entries())
    .sort(([keyA], [keyB]) => keyA.localeCompare(keyB))
    .map(([dateKey, items]) => ({
      dateKey,
      heading: formatCaracasDayHeading(dateKey),
      classes: items.classes,
      evaluations: items.evaluations,
      freeWindows: items.freeWindows,
      nonTeachingDates: items.nonTeachingDates,
    }));
}

/** Detects whether agenda metadata signals that no schedule has been confirmed yet. */
export function hasNoConfirmedSchedule(meta: {
  completeness: 'complete' | 'partial';
  warnings: readonly string[];
  missingFields: readonly string[];
}): boolean {
  if (meta.warnings.some((warning) => NO_SCHEDULE_WARNING_CODES.has(warning.trim()))) {
    return true;
  }
  return meta.completeness === 'partial' && meta.missingFields.includes('classes');
}
