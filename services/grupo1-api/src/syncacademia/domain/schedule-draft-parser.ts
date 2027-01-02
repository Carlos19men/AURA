import {
  ACADEMIC_TIMEZONE,
  DigitalPdfPattern,
  ExtractionConfidence,
  ExtractionIssueMessage,
  ISO_WEEKDAY_BY_TOKEN,
  ScheduleFieldLabel,
  ScheduleTimeBounds,
} from '../syncacademia.constants.js';
import type {
  DigitalPdfTextLine,
  ExtractedClassDraft,
  ExtractedField,
  ExtractionIssue,
  FieldLocator,
} from './digital-pdf-extraction.types.js';
import {
  ExtractedFieldStatus,
  ExtractionIssueCode,
  ExtractionIssueSeverity,
} from './syncacademia.enums.js';

/** Parsed local time range in `America/Caracas` with midnight detection. */
export interface ParsedCaracasTimeRange {
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
}

/** Optional period context resolved from headers or caller metadata. */
export interface ScheduleParseContext {
  fallbackPeriod?: {
    value: string;
    locator: FieldLocator | null;
  } | null;
}

/** Draft classes and issues produced from a sequence of PDF text lines. */
export interface ScheduleParseResult {
  classes: ExtractedClassDraft[];
  issues: ExtractionIssue[];
}

function normalizeToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function buildMissingField<T>(): ExtractedField<T> {
  return {
    value: null,
    status: ExtractedFieldStatus.MISSING,
    confidence: ExtractionConfidence.NONE,
    locator: null,
  };
}

function buildExtractedField<T>(
  value: T,
  locator: FieldLocator,
  confidence: number = ExtractionConfidence.HIGH,
): ExtractedField<T> {
  return {
    value,
    status: ExtractedFieldStatus.EXTRACTED,
    confidence,
    locator,
  };
}

function buildAmbiguousField<T>(locator: FieldLocator): ExtractedField<T> {
  return {
    value: null,
    status: ExtractedFieldStatus.AMBIGUOUS,
    confidence: ExtractionConfidence.AMBIGUOUS,
    locator,
  };
}

function buildLineLocator(line: DigitalPdfTextLine): FieldLocator {
  return {
    page: line.page,
    line: line.line,
    offset: line.offset,
    length: line.length,
  };
}

function buildSegmentLocator(
  line: DigitalPdfTextLine,
  segment: string,
): FieldLocator {
  const relativeOffset = Math.max(0, line.text.indexOf(segment));
  return {
    page: line.page,
    line: line.line,
    offset: line.offset + relativeOffset,
    length: segment.length,
  };
}

function formatClock(hours: number, minutes: number): string {
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** Maps a Spanish or English weekday token to its ISO weekday (1..7). */
export function parseIsoWeekday(rawToken: string): number | null {
  const normalized = normalizeToken(rawToken);
  const mapped = ISO_WEEKDAY_BY_TOKEN[normalized];
  if (!mapped) {
    return null;
  }
  const inBounds =
    mapped >= ScheduleTimeBounds.MIN_ISO_WEEKDAY &&
    mapped <= ScheduleTimeBounds.MAX_ISO_WEEKDAY;
  return inBounds ? mapped : null;
}

/** Parses a 24-hour local time range and flags midnight-crossing intervals. */
export function parseCaracasTimeRange(
  rawValue: string,
): ParsedCaracasTimeRange | null {
  const match = DigitalPdfPattern.TIME_RANGE.exec(rawValue.trim());
  if (!match) {
    return null;
  }

  const startHours = Number.parseInt(match[1] ?? '', 10);
  const startMinutes = Number.parseInt(match[2] ?? '', 10);
  const endHours = Number.parseInt(match[3] ?? '', 10);
  const endMinutes = Number.parseInt(match[4] ?? '', 10);

  const isInvalid =
    startHours > ScheduleTimeBounds.HOURS_MAX ||
    endHours > ScheduleTimeBounds.HOURS_MAX ||
    startMinutes > ScheduleTimeBounds.MINUTES_MAX ||
    endMinutes > ScheduleTimeBounds.MINUTES_MAX;
  if (isInvalid) {
    return null;
  }

  const startTotal =
    startHours * ScheduleTimeBounds.MINUTES_PER_HOUR + startMinutes;
  const endTotal = endHours * ScheduleTimeBounds.MINUTES_PER_HOUR + endMinutes;

  return {
    startTime: formatClock(startHours, startMinutes),
    endTime: formatClock(endHours, endMinutes),
    crossesMidnight: endTotal <= startTotal,
  };
}

function matchesLabel(label: string, aliases: readonly string[]): boolean {
  return aliases.includes(label);
}

function parseLabeledSegments(
  line: DigitalPdfTextLine,
): Array<{ label: string; value: string; locator: FieldLocator }> {
  const rawSegments = line.text.split(DigitalPdfPattern.FIELD_SEPARATOR);
  const entries: Array<{
    label: string;
    value: string;
    locator: FieldLocator;
  }> = [];

  for (const segment of rawSegments) {
    const match = DigitalPdfPattern.LABELED_FIELD.exec(segment.trim());
    if (!match) {
      continue;
    }
    const label = normalizeToken(match[1] ?? '');
    const value = (match[2] ?? '').trim();
    if (value.length > 0) {
      entries.push({
        label,
        value,
        locator: buildSegmentLocator(line, segment.trim()),
      });
    }
  }

  return entries;
}

function createEmptyDraft(
  fallbackPeriod: ScheduleParseContext['fallbackPeriod'],
): ExtractedClassDraft {
  return {
    subject: buildMissingField<string>(),
    course: buildMissingField<string>(),
    section: buildMissingField<string>(),
    dayOfWeekIso: buildMissingField<number>(),
    startTime: buildMissingField<string>(),
    endTime: buildMissingField<string>(),
    period: fallbackPeriod
      ? buildExtractedField(
          fallbackPeriod.value,
          fallbackPeriod.locator ?? { page: 1, line: 1, offset: 0, length: 0 },
          ExtractionConfidence.MEDIUM,
        )
      : buildMissingField<string>(),
    classroom: buildMissingField<string>(),
    instructor: buildMissingField<string>(),
    timezone: ACADEMIC_TIMEZONE,
    crossesMidnight: false,
  };
}

function applyDayEntry(
  draft: ExtractedClassDraft,
  entry: { value: string; locator: FieldLocator },
  issues: ExtractionIssue[],
): void {
  const weekday = parseIsoWeekday(entry.value);
  if (weekday !== null) {
    draft.dayOfWeekIso = buildExtractedField(weekday, entry.locator);
    return;
  }
  draft.dayOfWeekIso = buildAmbiguousField(entry.locator);
  issues.push({
    code: ExtractionIssueCode.UNKNOWN_WEEKDAY,
    severity: ExtractionIssueSeverity.WARNING,
    message: ExtractionIssueMessage.UNKNOWN_WEEKDAY,
    locator: entry.locator,
  });
}

function applyTimeEntry(
  draft: ExtractedClassDraft,
  entry: { value: string; locator: FieldLocator },
  issues: ExtractionIssue[],
): void {
  const range = parseCaracasTimeRange(entry.value);
  if (!range) {
    draft.startTime = buildAmbiguousField(entry.locator);
    draft.endTime = buildAmbiguousField(entry.locator);
    issues.push({
      code: ExtractionIssueCode.INVALID_TIME_RANGE,
      severity: ExtractionIssueSeverity.WARNING,
      message: ExtractionIssueMessage.INVALID_TIME_RANGE,
      locator: entry.locator,
    });
    return;
  }

  draft.startTime = buildExtractedField(range.startTime, entry.locator);
  draft.endTime = buildExtractedField(range.endTime, entry.locator);
  draft.crossesMidnight = range.crossesMidnight;
  if (range.crossesMidnight) {
    issues.push({
      code: ExtractionIssueCode.CROSSES_MIDNIGHT,
      severity: ExtractionIssueSeverity.WARNING,
      message: ExtractionIssueMessage.CROSSES_MIDNIGHT,
      locator: entry.locator,
    });
  }
}

function applyFieldEntry(
  draft: ExtractedClassDraft,
  entry: { label: string; value: string; locator: FieldLocator },
  issues: ExtractionIssue[],
): void {
  if (matchesLabel(entry.label, ScheduleFieldLabel.SUBJECT)) {
    draft.subject = buildExtractedField(entry.value, entry.locator);
  } else if (matchesLabel(entry.label, ScheduleFieldLabel.COURSE)) {
    draft.course = buildExtractedField(entry.value, entry.locator);
  } else if (matchesLabel(entry.label, ScheduleFieldLabel.SECTION)) {
    draft.section = buildExtractedField(entry.value, entry.locator);
  } else if (matchesLabel(entry.label, ScheduleFieldLabel.PERIOD)) {
    draft.period = buildExtractedField(entry.value, entry.locator);
  } else if (matchesLabel(entry.label, ScheduleFieldLabel.CLASSROOM)) {
    draft.classroom = buildExtractedField(entry.value, entry.locator);
  } else if (matchesLabel(entry.label, ScheduleFieldLabel.INSTRUCTOR)) {
    draft.instructor = buildExtractedField(entry.value, entry.locator);
  } else if (matchesLabel(entry.label, ScheduleFieldLabel.DAY)) {
    applyDayEntry(draft, entry, issues);
  } else if (matchesLabel(entry.label, ScheduleFieldLabel.TIME)) {
    applyTimeEntry(draft, entry, issues);
  }
}

const COMPACT_SCHEDULE_LINE_PATTERN =
  /^([a-záéíóúñ]+)\s+(\d{1,2}:\d{2}\s*(?:-|–|a|to)\s*\d{1,2}:\d{2})\s+(.+)$/i;
const COMPACT_LABELED_SEGMENT_PATTERN = /^([a-záéíóúñ]+)\s+(.+)$/i;

function parseCompactScheduleLine(
  line: DigitalPdfTextLine,
): {
  entries: Array<{ label: string; value: string; locator: FieldLocator }>;
} | null {
  const rawSegments = line.text
    .split(DigitalPdfPattern.FIELD_SEPARATOR)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
  if (rawSegments.length === 0) {
    return null;
  }

  const primary = COMPACT_SCHEDULE_LINE_PATTERN.exec(rawSegments[0] ?? '');
  if (!primary) {
    return null;
  }

  const dayToken = (primary[1] ?? '').trim();
  const timeValue = (primary[2] ?? '').trim();
  const subjectValue = (primary[3] ?? '').trim();
  if (parseIsoWeekday(dayToken) === null || subjectValue.length === 0) {
    return null;
  }

  const primaryLocator = buildSegmentLocator(line, rawSegments[0] ?? '');
  const entries: Array<{ label: string; value: string; locator: FieldLocator }> = [
    { label: 'dia', value: dayToken, locator: primaryLocator },
    { label: 'hora', value: timeValue, locator: primaryLocator },
    { label: 'materia', value: subjectValue, locator: primaryLocator },
  ];

  const knownSecondaryLabels = [
    ...ScheduleFieldLabel.CLASSROOM,
    ...ScheduleFieldLabel.INSTRUCTOR,
    ...ScheduleFieldLabel.SECTION,
    ...ScheduleFieldLabel.COURSE,
    ...ScheduleFieldLabel.PERIOD,
  ];

  for (let i = 1; i < rawSegments.length; i += 1) {
    const segment = rawSegments[i] ?? '';
    const colonMatch = DigitalPdfPattern.LABELED_FIELD.exec(segment);
    if (colonMatch) {
      const label = normalizeToken(colonMatch[1] ?? '');
      const value = (colonMatch[2] ?? '').trim();
      if (value.length > 0) {
        entries.push({
          label,
          value,
          locator: buildSegmentLocator(line, segment),
        });
      }
      continue;
    }

    const spaceMatch = COMPACT_LABELED_SEGMENT_PATTERN.exec(segment);
    if (spaceMatch) {
      const label = normalizeToken(spaceMatch[1] ?? '');
      const value = (spaceMatch[2] ?? '').trim();
      if (knownSecondaryLabels.includes(label) && value.length > 0) {
        entries.push({
          label,
          value,
          locator: buildSegmentLocator(line, segment),
        });
      }
    }
  }

  return { entries };
}

function isMetadataPeriodHeader(
  line: DigitalPdfTextLine,
): { value: string; locator: FieldLocator } | null {
  const labeledEntries = parseLabeledSegments(line);
  const periodEntry = labeledEntries.find((entry) =>
    matchesLabel(entry.label, ScheduleFieldLabel.PERIOD),
  );
  const hasClassField = labeledEntries.some(
    (entry) =>
      matchesLabel(entry.label, ScheduleFieldLabel.SUBJECT) ||
      matchesLabel(entry.label, ScheduleFieldLabel.COURSE) ||
      matchesLabel(entry.label, ScheduleFieldLabel.DAY) ||
      matchesLabel(entry.label, ScheduleFieldLabel.TIME),
  );
  if (periodEntry && !hasClassField) {
    return {
      value: periodEntry.value.trim(),
      locator: periodEntry.locator,
    };
  }

  const headerMatch = DigitalPdfPattern.PERIOD_HEADER.exec(line.text);
  const isSingleHeader = headerMatch !== null && !line.text.includes('|');
  if (isSingleHeader) {
    return {
      value: headerMatch[1] ?? '',
      locator: buildLineLocator(line),
    };
  }

  return null;
}

/**
 * Parses a single structured schedule line into a draft entry plus any
 * extraction issues without fabricating missing fields.
 */
export function parseScheduleLineToDraft(
  line: DigitalPdfTextLine,
  context: ScheduleParseContext = {},
): { draft: ExtractedClassDraft | null; issues: ExtractionIssue[] } {
  const issues: ExtractionIssue[] = [];
  const lineLocator = buildLineLocator(line);

  if (line.isIllegible) {
    issues.push({
      code: ExtractionIssueCode.ILLEGIBLE_TEXT_LINE,
      severity: ExtractionIssueSeverity.ERROR,
      message: ExtractionIssueMessage.ILLEGIBLE_TEXT_LINE,
      locator: lineLocator,
    });
    return { draft: null, issues };
  }

  const labeledEntries = parseLabeledSegments(line);
  const entries =
    labeledEntries.length > 0
      ? labeledEntries
      : (parseCompactScheduleLine(line)?.entries ?? []);
  if (entries.length === 0) {
    issues.push({
      code: ExtractionIssueCode.AMBIGUOUS_SCHEDULE_LINE,
      severity: ExtractionIssueSeverity.WARNING,
      message: ExtractionIssueMessage.AMBIGUOUS_SCHEDULE_LINE,
      locator: lineLocator,
    });
    return { draft: null, issues };
  }

  const draft = createEmptyDraft(context.fallbackPeriod);
  for (const entry of entries) {
    applyFieldEntry(draft, entry, issues);
  }

  const hasCoreIdentity =
    draft.subject.status === ExtractedFieldStatus.EXTRACTED ||
    draft.course.status === ExtractedFieldStatus.EXTRACTED;
  if (!hasCoreIdentity) {
    issues.push({
      code: ExtractionIssueCode.AMBIGUOUS_SCHEDULE_LINE,
      severity: ExtractionIssueSeverity.WARNING,
      message: ExtractionIssueMessage.AMBIGUOUS_SCHEDULE_LINE,
      locator: lineLocator,
    });
    return { draft: null, issues };
  }

  if (draft.period.status === ExtractedFieldStatus.MISSING) {
    issues.push({
      code: ExtractionIssueCode.MISSING_PERIOD_CONTEXT,
      severity: ExtractionIssueSeverity.INFO,
      message: ExtractionIssueMessage.MISSING_PERIOD_CONTEXT,
      locator: lineLocator,
    });
  }

  return { draft, issues };
}

/**
 * Parses all extracted lines from a digital PDF, capturing a period header
 * when present and accumulating drafts and structured issues.
 */
export function parseScheduleLinesToDraft(
  lines: readonly DigitalPdfTextLine[],
): ScheduleParseResult {
  const classes: ExtractedClassDraft[] = [];
  const issues: ExtractionIssue[] = [];
  let periodContext: ScheduleParseContext['fallbackPeriod'] = null;

  for (const line of lines) {
    const metadataPeriod = isMetadataPeriodHeader(line);
    if (metadataPeriod) {
      periodContext = metadataPeriod;
      continue;
    }

    const parsed = parseScheduleLineToDraft(line, {
      fallbackPeriod: periodContext,
    });
    if (parsed.draft) {
      classes.push(parsed.draft);
    }
    issues.push(...parsed.issues);
  }

  return { classes, issues };
}
