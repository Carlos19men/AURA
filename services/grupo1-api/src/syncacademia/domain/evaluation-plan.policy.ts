import {
  EvaluationPlanDefaults,
  EvaluationPlanErrorDetail,
  EvaluationPlanLimits,
  EvaluationPlanPattern,
} from '../evaluation-plan.constants.js';
import { SAFE_DOCUMENT_ID_PATTERN } from '../syncacademia.constants.js';
import type {
  EvaluationPlanItemInput,
  EvaluationPlanView,
  PersistedEvaluationPlan,
} from './evaluation-plan.types.js';

/** Validation result returned by pure evaluation plan policy checks. */
export type EvaluationPlanValidationResult =
  | { valid: true }
  | { valid: false; detail: string };

/** Checks whether a string is a real YYYY-MM-DD calendar date. */
export function isValidIsoCalendarDate(value: string): boolean {
  if (!EvaluationPlanPattern.DATE_ISO.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

/**
 * Converts a plan evaluation date/time (in America/Caracas) into a UTC Date.
 * When `time` is null, uses end of day in Caracas (23:59:59-04:00).
 */
export function toCaracasDueDate(date: string, time: string | null): Date {
  const localTime = time
    ? `${time}:00`
    : EvaluationPlanDefaults.END_OF_DAY_TIME;
  return new Date(
    `${date}T${localTime}${EvaluationPlanDefaults.CARACAS_UTC_OFFSET}`,
  );
}

/** Returns true when the given due date falls inside the `[from, to)` window. */
export function isWithinInterval(dueAt: Date, from: Date, to: Date): boolean {
  const ts = dueAt.getTime();
  return ts >= from.getTime() && ts < to.getTime();
}

/** Validates a confirmation payload against all domain limits. */
export function validateEvaluationPlanInput(input: {
  documentId: string;
  courseName: string;
  evaluations: EvaluationPlanItemInput[];
}): EvaluationPlanValidationResult {
  const documentId = input.documentId.trim();
  if (
    documentId.length < EvaluationPlanLimits.MIN_TEXT_LENGTH ||
    documentId.length > EvaluationPlanLimits.MAX_DOCUMENT_ID_LENGTH ||
    !SAFE_DOCUMENT_ID_PATTERN.test(documentId)
  ) {
    return {
      valid: false,
      detail: EvaluationPlanErrorDetail.INVALID_DOCUMENT_ID,
    };
  }

  const courseName = input.courseName.trim();
  if (
    courseName.length < EvaluationPlanLimits.MIN_TEXT_LENGTH ||
    courseName.length > EvaluationPlanLimits.MAX_TEXT_LENGTH
  ) {
    return {
      valid: false,
      detail: EvaluationPlanErrorDetail.INVALID_COURSE_NAME,
    };
  }

  if (
    !Array.isArray(input.evaluations) ||
    input.evaluations.length < EvaluationPlanLimits.MIN_EVALUATIONS ||
    input.evaluations.length > EvaluationPlanLimits.MAX_EVALUATIONS
  ) {
    return {
      valid: false,
      detail: EvaluationPlanErrorDetail.INVALID_EVALUATIONS_COUNT,
    };
  }

  for (const item of input.evaluations) {
    const itemResult = validateEvaluationItem(item);
    if (!itemResult.valid) {
      return itemResult;
    }
  }

  return { valid: true };
}

function validateEvaluationItem(
  item: EvaluationPlanItemInput,
): EvaluationPlanValidationResult {
  const title = typeof item.title === 'string' ? item.title.trim() : '';
  if (
    title.length < EvaluationPlanLimits.MIN_TEXT_LENGTH ||
    title.length > EvaluationPlanLimits.MAX_TEXT_LENGTH
  ) {
    return {
      valid: false,
      detail: EvaluationPlanErrorDetail.INVALID_EVALUATION_TITLE,
    };
  }

  if (typeof item.date !== 'string' || !isValidIsoCalendarDate(item.date)) {
    return {
      valid: false,
      detail: EvaluationPlanErrorDetail.INVALID_EVALUATION_DATE,
    };
  }

  if (
    item.time !== null &&
    (typeof item.time !== 'string' ||
      !EvaluationPlanPattern.TIME_HH_MM.test(item.time))
  ) {
    return {
      valid: false,
      detail: EvaluationPlanErrorDetail.INVALID_EVALUATION_TIME,
    };
  }

  if (item.weight !== null) {
    const isValidNumber =
      typeof item.weight === 'number' &&
      Number.isFinite(item.weight) &&
      item.weight >= EvaluationPlanLimits.MIN_WEIGHT &&
      item.weight <= EvaluationPlanLimits.MAX_WEIGHT;
    if (!isValidNumber) {
      return {
        valid: false,
        detail: EvaluationPlanErrorDetail.INVALID_EVALUATION_WEIGHT,
      };
    }
  }

  return { valid: true };
}

/** Maps a persisted plan entity to the public API contract view. */
export function toEvaluationPlanView(
  plan: PersistedEvaluationPlan,
): EvaluationPlanView {
  return {
    planId: plan.id,
    documentId: plan.documentId,
    courseName: plan.courseName,
    confirmedAt: plan.confirmedAt.toISOString(),
    evaluations: plan.evaluations.map((item) => ({
      evaluationId: item.id,
      title: item.title,
      date: item.date,
      time: item.time,
      weight: item.weight,
    })),
  };
}
