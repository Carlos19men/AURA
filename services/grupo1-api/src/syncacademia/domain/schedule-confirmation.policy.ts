import { createHash } from 'node:crypto';
import type { ImportDraft, ImportDraftClassItem } from './import-draft.types.js';
import {
  DEFAULT_UNTITLED_CLASS_TITLE,
  MAX_CLASS_TEXT_LENGTH,
  MAX_CONFIRMED_CLASSES,
  MIN_CONFIRMED_CLASSES,
  SCHEDULE_CLASS_MODALITIES,
  SCHEDULE_MS_PER_HOUR,
  SCHEDULE_REVIEW_EXPIRY_HOURS,
  ScheduleConfirmationErrorDetail,
  UNKNOWN_DOCUMENT_ID,
} from '../schedule-confirmation.constants.js';
import {
  ACADEMIC_TIMEZONE,
  MAX_IDENTIFIER_LENGTH,
  ScheduleTimeBounds,
} from '../syncacademia.constants.js';
import {
  LOCAL_TIME_PATTERN,
} from '../resource-catalog.constants.js';
import { isValidIsoDate, toIsoDateString } from './resource-catalog.policy.js';
import { ScheduleClassModality } from './syncacademia.enums.js';

/** Confirmed schedule class entry aligned with the OpenAPI ConfirmedClass schema. */
export interface ConfirmedClassInput {
  subjectId: string;
  courseOfferingId: string | null;
  title: string;
  dayOfWeek: number;
  startLocalTime: string;
  endLocalTime: string;
  timeZone: string;
  startsOn: string;
  endsOn: string;
  room: string | null;
  teacher: string | null;
  modality: ScheduleClassModality;
}

/** Contract DraftClass entry aligned with the OpenAPI ImportDraft schema. */
export interface ContractDraftClass {
  subjectId: string | null;
  courseOfferingId: string | null;
  title: string;
  dayOfWeek: number | null;
  startLocalTime: string | null;
  endLocalTime: string | null;
  timeZone: string;
  startsOn: string | null;
  endsOn: string | null;
  room: string | null;
  teacher: string | null;
  modality: ScheduleClassModality;
}

/** Contract issue entry aligned with the OpenAPI ImportDraft schema. */
export interface ContractDraftIssue {
  path: string;
  message: string;
}

/** Contract ImportDraft payload aligned with the OpenAPI specification. */
export interface ContractImportDraft {
  importId: string;
  version: number;
  periodId: string;
  documentId: string;
  classes: ContractDraftClass[];
  issues: ContractDraftIssue[];
}

/** Academic period date bounds used to validate confirmed schedule classes. */
export interface PeriodDateBounds {
  startsOn: string;
  endsOn: string;
}

/** Result of validating confirmed schedule class invariants. */
export type ScheduleValidationResult =
  | { valid: true }
  | { valid: false; detail: string };

const DRAFT_FIELD_TO_CONTRACT_PATH: Readonly<Record<string, string>> = {
  subjectId: 'subjectId',
  courseOfferingId: 'courseOfferingId',
  period: 'periodId',
  dayOfWeekIso: 'dayOfWeek',
  startTime: 'startLocalTime',
  endTime: 'endLocalTime',
  classroom: 'room',
  instructor: 'teacher',
};

const MODALITY_SET: ReadonlySet<string> = new Set(SCHEDULE_CLASS_MODALITIES);

/** Parameters passed when checking draft expiration against the 24-hour review window. */
export interface CheckDraftExpiryParams {
  explicitExpiresAt?: unknown;
  referenceDate: Date;
  now?: Date;
}

/** Returns true when an unconfirmed draft has exceeded its review expiration window. */
export function isImportDraftExpired(params: CheckDraftExpiryParams): boolean {
  const nowMs = (params.now ?? new Date()).getTime();
  if (typeof params.explicitExpiresAt === 'string') {
    const explicitMs = Date.parse(params.explicitExpiresAt);
    if (!Number.isNaN(explicitMs)) {
      return explicitMs <= nowMs;
    }
  }

  const maxAgeMs = SCHEDULE_REVIEW_EXPIRY_HOURS * SCHEDULE_MS_PER_HOUR;
  return nowMs - params.referenceDate.getTime() > maxAgeMs;
}

function validateOptionalIdentifier(value: string | null): ScheduleValidationResult {
  if (value === null) {
    return { valid: true };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.MISSING_REQUIRED_CLASS_FIELD,
    };
  }
  if (trimmed.length > MAX_IDENTIFIER_LENGTH) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_CLASS_FIELD_LENGTH,
    };
  }
  return { valid: true };
}

function validateOptionalText(value: string | null): ScheduleValidationResult {
  if (value === null) {
    return { valid: true };
  }
  if (value.trim().length > MAX_CLASS_TEXT_LENGTH) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_CLASS_FIELD_LENGTH,
    };
  }
  return { valid: true };
}

function validateSingleClass(
  entry: ConfirmedClassInput,
  periodBounds: PeriodDateBounds,
): ScheduleValidationResult {
  const subjectId = entry.subjectId?.trim() ?? '';
  const title = entry.title?.trim() ?? '';
  if (subjectId.length === 0 || title.length === 0) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.MISSING_REQUIRED_CLASS_FIELD,
    };
  }
  if (
    subjectId.length > MAX_IDENTIFIER_LENGTH ||
    title.length > MAX_CLASS_TEXT_LENGTH
  ) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_CLASS_FIELD_LENGTH,
    };
  }

  const offeringCheck = validateOptionalIdentifier(entry.courseOfferingId);
  if (!offeringCheck.valid) {
    return offeringCheck;
  }

  const roomCheck = validateOptionalText(entry.room);
  if (!roomCheck.valid) {
    return roomCheck;
  }
  const teacherCheck = validateOptionalText(entry.teacher);
  if (!teacherCheck.valid) {
    return teacherCheck;
  }

  const isDayValid =
    Number.isInteger(entry.dayOfWeek) &&
    entry.dayOfWeek >= ScheduleTimeBounds.MIN_ISO_WEEKDAY &&
    entry.dayOfWeek <= ScheduleTimeBounds.MAX_ISO_WEEKDAY;
  if (!isDayValid) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_DAY_OF_WEEK,
    };
  }

  if (entry.timeZone !== ACADEMIC_TIMEZONE) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_TIME_ZONE,
    };
  }

  const hasValidTimeFormat =
    LOCAL_TIME_PATTERN.test(entry.startLocalTime) &&
    LOCAL_TIME_PATTERN.test(entry.endLocalTime);
  if (!hasValidTimeFormat || entry.startLocalTime >= entry.endLocalTime) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_LOCAL_TIME,
    };
  }

  if (!isValidIsoDate(entry.startsOn) || !isValidIsoDate(entry.endsOn)) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_DATE_FORMAT,
    };
  }
  if (entry.startsOn > entry.endsOn) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_DATE_RANGE,
    };
  }
  const isOutsidePeriod =
    entry.startsOn < periodBounds.startsOn ||
    entry.endsOn > periodBounds.endsOn;
  if (isOutsidePeriod) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.CLASS_DATE_OUTSIDE_PERIOD,
    };
  }

  if (!MODALITY_SET.has(entry.modality)) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_MODALITY,
    };
  }

  return { valid: true };
}

/** Validates corrected classes against required fields, timezone, time order, and period bounds. */
export function validateConfirmedClasses(
  classes: readonly ConfirmedClassInput[],
  periodBounds: PeriodDateBounds,
): ScheduleValidationResult {
  if (classes.length < MIN_CONFIRMED_CLASSES) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.EMPTY_CLASSES,
    };
  }
  if (classes.length > MAX_CONFIRMED_CLASSES) {
    return {
      valid: false,
      detail: ScheduleConfirmationErrorDetail.TOO_MANY_CLASSES,
    };
  }

  const seenKeys = new Set<string>();
  for (const entry of classes) {
    const check = validateSingleClass(entry, periodBounds);
    if (!check.valid) {
      return check;
    }

    const dedupeKey = [
      entry.subjectId.trim(),
      entry.dayOfWeek,
      entry.startLocalTime,
      entry.endLocalTime,
      entry.startsOn,
      entry.endsOn,
    ].join('|');
    if (seenKeys.has(dedupeKey)) {
      return {
        valid: false,
        detail: ScheduleConfirmationErrorDetail.DUPLICATE_CONFIRMED_CLASS,
      };
    }
    seenKeys.add(dedupeKey);
  }

  return { valid: true };
}

function normalizeOptionalString(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Trims text fields and returns classes ordered deterministically for storage and hashing. */
export function normalizeConfirmedClasses(
  classes: readonly ConfirmedClassInput[],
): ConfirmedClassInput[] {
  return classes
    .map((entry) => ({
      subjectId: entry.subjectId.trim(),
      courseOfferingId: normalizeOptionalString(entry.courseOfferingId),
      title: entry.title.trim(),
      dayOfWeek: entry.dayOfWeek,
      startLocalTime: entry.startLocalTime,
      endLocalTime: entry.endLocalTime,
      timeZone: entry.timeZone,
      startsOn: entry.startsOn,
      endsOn: entry.endsOn,
      room: normalizeOptionalString(entry.room),
      teacher: normalizeOptionalString(entry.teacher),
      modality: entry.modality,
    }))
    .sort((left, right) => {
      if (left.dayOfWeek !== right.dayOfWeek) {
        return left.dayOfWeek - right.dayOfWeek;
      }
      if (left.startLocalTime !== right.startLocalTime) {
        return left.startLocalTime.localeCompare(right.startLocalTime);
      }
      return left.subjectId.localeCompare(right.subjectId);
    });
}

function canonicalizeForHash(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeForHash(item));
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      if (record[key] !== undefined) {
        sorted[key] = canonicalizeForHash(record[key]);
      }
    }
    return sorted;
  }
  return value;
}

/** Computes a deterministic SHA-256 hash for idempotent schedule confirmation checks. */
export function computeScheduleConfirmationRequestHash(
  importId: string,
  payload: { expectedVersion: number; classes: readonly ConfirmedClassInput[] },
): string {
  const canonical = JSON.stringify({
    importId,
    payload: canonicalizeForHash(payload),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

function mapDraftItemToContractClass(
  item: ImportDraftClassItem,
  periodBounds: PeriodDateBounds | null,
): ContractDraftClass {
  const { fields } = item;
  const titleCandidate =
    fields.subject.value?.trim() ||
    fields.course.value?.trim() ||
    DEFAULT_UNTITLED_CLASS_TITLE;

  return {
    subjectId: item.subjectId,
    courseOfferingId: item.courseOfferingId,
    title: titleCandidate,
    dayOfWeek: fields.dayOfWeekIso.value,
    startLocalTime: fields.startTime.value,
    endLocalTime: fields.endTime.value,
    timeZone: ACADEMIC_TIMEZONE,
    startsOn: periodBounds?.startsOn ?? null,
    endsOn: periodBounds?.endsOn ?? null,
    room: fields.classroom.value,
    teacher: fields.instructor.value,
    modality: ScheduleClassModality.UNKNOWN,
  };
}

function resolveIssuePath(
  draftItemId: string | null,
  field: string | null,
  indexByItemId: ReadonlyMap<string, number>,
): string {
  if (!field) {
    if (draftItemId !== null && indexByItemId.has(draftItemId)) {
      return `classes[${indexByItemId.get(draftItemId)}]`;
    }
    return 'classes';
  }

  const mappedField = DRAFT_FIELD_TO_CONTRACT_PATH[field] ?? field;
  if (mappedField === 'periodId') {
    return 'periodId';
  }
  if (draftItemId !== null && indexByItemId.has(draftItemId)) {
    return `classes[${indexByItemId.get(draftItemId)}].${mappedField}`;
  }
  return mappedField;
}

/** Parameters required to project an internal ImportDraft into the OpenAPI contract shape. */
export interface MapStoredDraftParams {
  importId: string;
  version: number;
  periodExternalId: string;
  documentId: string | null;
  periodStartsAt: Date | null;
  periodEndsAt: Date | null;
  draft: ImportDraft;
}

/** Projects a persisted internal ImportDraft into the OpenAPI ImportDraft contract shape. */
export function mapStoredDraftToContractDraft(
  params: MapStoredDraftParams,
): ContractImportDraft {
  const periodBounds =
    params.periodStartsAt && params.periodEndsAt
      ? {
          startsOn: toIsoDateString(params.periodStartsAt),
          endsOn: toIsoDateString(params.periodEndsAt),
        }
      : null;

  const indexByItemId = new Map<string, number>();
  const classes = params.draft.items.map((item, index) => {
    indexByItemId.set(item.draftItemId, index);
    return mapDraftItemToContractClass(item, periodBounds);
  });

  const issues: ContractDraftIssue[] = params.draft.issues.map((issue) => ({
    path: resolveIssuePath(issue.draftItemId, issue.field, indexByItemId),
    message: issue.message,
  }));

  return {
    importId: params.importId,
    version: params.version,
    periodId: params.periodExternalId,
    documentId: params.documentId ?? UNKNOWN_DOCUMENT_ID,
    classes,
    issues,
  };
}
