import {
  DRAFT_ID_PREFIX,
  DRAFT_ITEM_ID_PREFIX,
  DraftFieldName,
  DraftIssueMessage,
  ExtractionIssueMessage,
  IMPORT_NEEDS_INPUT_WARNING,
  REVIEW_CONFIDENCE_THRESHOLD,
  ScheduleTimeBounds,
} from '../syncacademia.constants.js';
import type {
  DigitalPdfExtractionDraft,
  ExtractedClassDraft,
} from './digital-pdf-extraction.types.js';
import type {
  ImportDraft,
  ImportDraftClassItem,
  ImportDraftConflict,
  ImportDraftIssue,
  ImportDraftSummary,
  SubjectResolutionMap,
} from './import-draft.types.js';
import {
  DraftBlockingReason,
  DraftConflictType,
  ExtractedFieldStatus,
  ExtractionIssueSeverity,
  ImportDraftLifecycle,
} from './syncacademia.enums.js';

/** Optional explicit resolvers passed when constructing an ImportDraft. */
export interface BuildImportDraftOptions {
  subjectIdByKey?: SubjectResolutionMap;
  courseOfferingIdByKey?: Readonly<Record<string, string>>;
  draftId?: string;
}

function normalizeLookupKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function lookupExplicitId(
  fields: ExtractedClassDraft,
  map: Readonly<Record<string, string>> | undefined,
): string | null {
  if (!map) {
    return null;
  }

  const courseKey = fields.course.value
    ? normalizeLookupKey(fields.course.value)
    : null;
  if (courseKey && map[courseKey]) {
    return map[courseKey];
  }

  const subjectKey = fields.subject.value
    ? normalizeLookupKey(fields.subject.value)
    : null;
  if (subjectKey && map[subjectKey]) {
    return map[subjectKey];
  }

  return null;
}

/** Resolves an explicit `subjectId` without inferring unknown values. */
export function resolveSubjectId(
  fields: ExtractedClassDraft,
  resolutionMap?: SubjectResolutionMap,
): string | null {
  return lookupExplicitId(fields, resolutionMap);
}

function parseClockToMinutes(value: string | null): number | null {
  if (!value) {
    return null;
  }
  const parts = value.split(':');
  if (parts.length !== 2) {
    return null;
  }
  const hours = Number.parseInt(parts[0] ?? '', 10);
  const minutes = Number.parseInt(parts[1] ?? '', 10);
  if (!Number.isSafeInteger(hours) || !Number.isSafeInteger(minutes)) {
    return null;
  }
  return hours * ScheduleTimeBounds.MINUTES_PER_HOUR + minutes;
}

function addUnique<T>(target: T[], value: T): void {
  if (!target.includes(value)) {
    target.push(value);
  }
}

function collectItemBlockers(
  item: ImportDraftClassItem,
  issues: ImportDraftIssue[],
  missingFields: string[],
): void {
  const { fields } = item;

  if (!item.subjectId) {
    addUnique(item.blockingReasons, DraftBlockingReason.MISSING_SUBJECT_ID);
    addUnique(missingFields, DraftFieldName.SUBJECT_ID);
    issues.push({
      code: DraftBlockingReason.MISSING_SUBJECT_ID,
      severity: ExtractionIssueSeverity.ERROR,
      blocking: true,
      field: DraftFieldName.SUBJECT_ID,
      draftItemId: item.draftItemId,
      message: DraftIssueMessage.MISSING_SUBJECT_ID,
      locator: fields.subject.locator ?? fields.course.locator,
    });
  }

  if (fields.period.status !== ExtractedFieldStatus.EXTRACTED) {
    addUnique(item.blockingReasons, DraftBlockingReason.MISSING_PERIOD);
    addUnique(missingFields, DraftFieldName.PERIOD);
    issues.push({
      code: DraftBlockingReason.MISSING_PERIOD,
      severity: ExtractionIssueSeverity.ERROR,
      blocking: true,
      field: DraftFieldName.PERIOD,
      draftItemId: item.draftItemId,
      message: DraftIssueMessage.MISSING_PERIOD,
      locator: fields.period.locator,
    });
  }

  if (fields.dayOfWeekIso.status !== ExtractedFieldStatus.EXTRACTED) {
    addUnique(item.blockingReasons, DraftBlockingReason.MISSING_WEEKDAY);
    addUnique(missingFields, DraftFieldName.DAY_OF_WEEK_ISO);
    issues.push({
      code: DraftBlockingReason.MISSING_WEEKDAY,
      severity: ExtractionIssueSeverity.ERROR,
      blocking: true,
      field: DraftFieldName.DAY_OF_WEEK_ISO,
      draftItemId: item.draftItemId,
      message: DraftIssueMessage.MISSING_WEEKDAY,
      locator: fields.dayOfWeekIso.locator,
    });
  }

  const hasValidTime =
    fields.startTime.status === ExtractedFieldStatus.EXTRACTED &&
    fields.endTime.status === ExtractedFieldStatus.EXTRACTED;
  if (!hasValidTime) {
    addUnique(
      item.blockingReasons,
      DraftBlockingReason.INVALID_OR_MISSING_TIME,
    );
    addUnique(missingFields, DraftFieldName.START_TIME);
    addUnique(missingFields, DraftFieldName.END_TIME);
    issues.push({
      code: DraftBlockingReason.INVALID_OR_MISSING_TIME,
      severity: ExtractionIssueSeverity.ERROR,
      blocking: true,
      field: DraftFieldName.START_TIME,
      draftItemId: item.draftItemId,
      message: DraftIssueMessage.INVALID_OR_MISSING_TIME,
      locator: fields.startTime.locator ?? fields.endTime.locator,
    });
  }

  const fieldEntries = [
    { name: DraftFieldName.PERIOD, field: fields.period },
    { name: DraftFieldName.DAY_OF_WEEK_ISO, field: fields.dayOfWeekIso },
    { name: DraftFieldName.START_TIME, field: fields.startTime },
    { name: DraftFieldName.END_TIME, field: fields.endTime },
  ];

  for (const entry of fieldEntries) {
    const isLowConfidence =
      entry.field.status === ExtractedFieldStatus.EXTRACTED &&
      entry.field.confidence < REVIEW_CONFIDENCE_THRESHOLD;
    if (isLowConfidence) {
      addUnique(item.blockingReasons, DraftBlockingReason.AMBIGUOUS_VALUE);
      issues.push({
        code: DraftBlockingReason.AMBIGUOUS_VALUE,
        severity: ExtractionIssueSeverity.WARNING,
        blocking: true,
        field: entry.name,
        draftItemId: item.draftItemId,
        message: DraftIssueMessage.LOW_CONFIDENCE_VALUE,
        locator: entry.field.locator,
      });
    }
  }
}

/** Detects duplicate entries and same-day overlapping intervals in a draft. */
export function detectDraftConflicts(
  items: readonly ImportDraftClassItem[],
): ImportDraftConflict[] {
  const conflicts: ImportDraftConflict[] = [];

  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const first = items[i]!;
      const second = items[j]!;
      const sameDay =
        first.fields.dayOfWeekIso.value !== null &&
        first.fields.dayOfWeekIso.value === second.fields.dayOfWeekIso.value;
      if (!sameDay) {
        continue;
      }

      const day = first.fields.dayOfWeekIso.value!;
      const startA = parseClockToMinutes(first.fields.startTime.value);
      const endA = parseClockToMinutes(first.fields.endTime.value);
      const startB = parseClockToMinutes(second.fields.startTime.value);
      const endB = parseClockToMinutes(second.fields.endTime.value);
      if (startA === null || endA === null || startB === null || endB === null) {
        continue;
      }

      const sameSubject =
        first.fields.subject.value !== null &&
        second.fields.subject.value !== null &&
        normalizeLookupKey(first.fields.subject.value) ===
          normalizeLookupKey(second.fields.subject.value);
      const exactSameTime = startA === startB && endA === endB;

      if (sameSubject && exactSameTime) {
        conflicts.push({
          type: DraftConflictType.DUPLICATE_CLASS,
          dayOfWeekIso: day,
          draftItemIds: [first.draftItemId, second.draftItemId],
          message: DraftIssueMessage.DUPLICATE_CLASS,
        });
        addUnique(first.blockingReasons, DraftBlockingReason.DUPLICATE_CLASS);
        addUnique(second.blockingReasons, DraftBlockingReason.DUPLICATE_CLASS);
        continue;
      }

      const canCheckOverlap =
        !first.fields.crossesMidnight && !second.fields.crossesMidnight;
      if (canCheckOverlap && startA < endB && startB < endA) {
        conflicts.push({
          type: DraftConflictType.TIME_OVERLAP,
          dayOfWeekIso: day,
          draftItemIds: [first.draftItemId, second.draftItemId],
          message: DraftIssueMessage.TIME_CONFLICT,
        });
        addUnique(first.blockingReasons, DraftBlockingReason.TIME_CONFLICT);
        addUnique(second.blockingReasons, DraftBlockingReason.TIME_CONFLICT);
      }
    }
  }

  return conflicts;
}

/** Summarizes an ImportDraft into metadata safe for API responses and logs. */
export function summarizeImportDraft(draft: ImportDraft): ImportDraftSummary {
  const blockingCount = draft.issues.filter((issue) => issue.blocking).length;
  return {
    draftId: draft.draftId,
    lifecycle: draft.lifecycle,
    canConfirm: draft.canConfirm,
    requiresReview: draft.requiresReview,
    itemCount: draft.items.length,
    blockingCount,
    conflictCount: draft.conflicts.length,
    missingFields: [...draft.missingFields],
  };
}

/**
 * Builds an unconfirmed ImportDraft from an extraction draft, surfacing every
 * blocker, missing field, and conflict without inferring unknown values.
 */
export function buildImportDraft(
  extraction: DigitalPdfExtractionDraft,
  options: BuildImportDraftOptions = {},
): ImportDraft {
  const draftId =
    options.draftId ??
    `${DRAFT_ID_PREFIX}${extraction.source.documentId}-v${extraction.source.version}`;
  const missingFields: string[] = [];
  const issues: ImportDraftIssue[] = extraction.issues.map((issue) => ({
    code: issue.code,
    severity: issue.severity,
    blocking: issue.severity === ExtractionIssueSeverity.ERROR,
    field: null,
    draftItemId: null,
    message: issue.message,
    locator: issue.locator,
  }));

  const items: ImportDraftClassItem[] = extraction.classes.map(
    (fields, index) => ({
      draftItemId: `${DRAFT_ITEM_ID_PREFIX}${index + 1}`,
      subjectId: resolveSubjectId(fields, options.subjectIdByKey),
      courseOfferingId: lookupExplicitId(fields, options.courseOfferingIdByKey),
      fields,
      blockingReasons: [],
      canConfirm: true,
    }),
  );

  for (const item of items) {
    collectItemBlockers(item, issues, missingFields);
  }

  const conflicts = detectDraftConflicts(items);
  for (const conflict of conflicts) {
    issues.push({
      code: conflict.type,
      severity: ExtractionIssueSeverity.ERROR,
      blocking: true,
      field: DraftFieldName.START_TIME,
      draftItemId: conflict.draftItemIds[0],
      message: conflict.message,
      locator: null,
    });
  }

  if (extraction.requiresOcr) {
    issues.push({
      code: DraftBlockingReason.OCR_REQUIRED,
      severity: ExtractionIssueSeverity.ERROR,
      blocking: true,
      field: null,
      draftItemId: null,
      message: ExtractionIssueMessage.OCR_REQUIRED_NOT_EXECUTED,
      locator: null,
    });
  } else if (items.length === 0) {
    issues.push({
      code: DraftBlockingReason.NO_CLASSES_EXTRACTED,
      severity: ExtractionIssueSeverity.ERROR,
      blocking: true,
      field: null,
      draftItemId: null,
      message: DraftIssueMessage.NO_CLASSES_EXTRACTED,
      locator: null,
    });
  }

  for (const item of items) {
    item.canConfirm = item.blockingReasons.length === 0;
  }

  const hasBlockingIssue = issues.some((issue) => issue.blocking);
  const canConfirm = items.length > 0 && !hasBlockingIssue;
  const requiresReview = !canConfirm;
  const warnings = requiresReview
    ? [...new Set([...extraction.warnings, IMPORT_NEEDS_INPUT_WARNING])]
    : [...extraction.warnings];

  return {
    draftId,
    lifecycle: requiresReview
      ? ImportDraftLifecycle.NEEDS_INPUT
      : ImportDraftLifecycle.DRAFT_READY,
    source: extraction.source,
    timezone: extraction.timezone,
    confirmed: false,
    canConfirm,
    requiresReview,
    items,
    issues,
    conflicts,
    missingFields,
    warnings,
  };
}
