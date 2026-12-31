import {
  EVALUATION_PLAN_MAX_DATE_RANGE_DAYS,
  EVALUATION_PLAN_MAX_ITEMS,
  EVALUATION_PLAN_MAX_TEXT_LENGTH,
  EVALUATION_PLAN_MAX_WEIGHT,
  EVALUATION_PLAN_MAX_YEAR_DRIFT,
  EVALUATION_PLAN_MIN_WEIGHT,
  EVALUATION_PLAN_MS_PER_DAY,
  EVALUATION_PLAN_WEIGHT_TOLERANCE,
  EvaluationPlanIssue,
  EvaluationPlanItemIssue,
} from '../g1-catalog.constants.js';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_DAY_PATTERN = /^\d{2}-\d{2}$/;
/** Plans write dates day first, and the model sometimes copies them as written. */
const DAY_FIRST_PATTERN = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/;
const TIME_HM_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Normalized evaluation item returned by the extraction endpoint before student confirmation. */
export interface ExtractedEvaluationItem {
  title: string;
  date: string | null;
  time: string | null;
  weight: number | null;
  issues: EvaluationPlanItemIssue[];
}

/** Normalized extraction payload returned by POST /g1/syncacademia/evaluation-plans/extract. */
export interface ExtractedEvaluationPlan {
  documentId: string;
  courseName: string;
  evaluations: ExtractedEvaluationItem[];
  issues: EvaluationPlanIssue[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampText(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().slice(0, EVALUATION_PLAN_MAX_TEXT_LENGTH);
}

function parseIsoDateMs(value: unknown): { date: string; ms: number } | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!ISO_DATE_PATTERN.test(trimmed)) {
    return null;
  }
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    return null;
  }
  return { date: trimmed, ms: parsed.getTime() };
}

/** Picks the year that puts `monthDay` closest to `today`. */
function nearestYearDate(monthDay: string, today: Date): { date: string; ms: number } | null {
  const year = today.getUTCFullYear();
  const candidates = [year - 1, year, year + 1]
    .map((candidate) => parseIsoDateMs(`${candidate}-${monthDay}`))
    .filter((entry) => entry !== null);
  candidates.sort((a, b) => Math.abs(a.ms - today.getTime()) - Math.abs(b.ms - today.getTime()));
  return candidates[0] ?? null;
}

function resolveDate(value: unknown, today: Date): { date: string; ms: number } | null {
  const raw = typeof value === 'string' ? value.trim() : '';
  const text = raw.replace(
    DAY_FIRST_PATTERN,
    (_match, day: string, month: string, year: string) =>
      `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`,
  );
  if (MONTH_DAY_PATTERN.test(text)) {
    return nearestYearDate(text, today);
  }
  const parsed = parseIsoDateMs(text);
  if (!parsed) {
    return null;
  }
  const drift = Math.abs(Number(parsed.date.slice(0, 4)) - today.getUTCFullYear());
  return drift > EVALUATION_PLAN_MAX_YEAR_DRIFT
    ? nearestYearDate(parsed.date.slice(5), today)
    : parsed;
}

function normalizeTime(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return TIME_HM_PATTERN.test(trimmed) ? trimmed : null;
}

function clampWeight(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  const clamped = Math.min(EVALUATION_PLAN_MAX_WEIGHT, Math.max(EVALUATION_PLAN_MIN_WEIGHT, value));
  return Math.round(clamped * 100) / 100;
}

function computeMedianMs(timestamps: number[]): number | null {
  if (timestamps.length === 0) {
    return null;
  }
  const sorted = [...timestamps].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle];
  }
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

function computePlanIssues(evaluations: ExtractedEvaluationItem[]): EvaluationPlanIssue[] {
  if (evaluations.length === 0) {
    return [EvaluationPlanIssue.NO_EVALUATIONS_FOUND];
  }
  const hasAnyWeight = evaluations.some((item) => item.weight !== null);
  if (!hasAnyWeight) {
    return [];
  }
  const totalWeight = evaluations.reduce((sum, item) => sum + (item.weight ?? 0), 0);
  if (Math.abs(totalWeight - EVALUATION_PLAN_MAX_WEIGHT) > EVALUATION_PLAN_WEIGHT_TOLERANCE) {
    return [EvaluationPlanIssue.WEIGHT_TOTAL_NOT_100];
  }
  return [];
}

/**
 * Parses, validates, clamps, and annotates raw model JSON for an evaluation plan.
 * Computes item-level and plan-level issue codes server side without inventing dates.
 */
export function normalizeExtractedEvaluationPlan(
  rawJson: string,
  documentId: string,
  today: Date = new Date(),
): ExtractedEvaluationPlan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      documentId,
      courseName: '',
      evaluations: [],
      issues: [EvaluationPlanIssue.NO_EVALUATIONS_FOUND],
    };
  }

  if (!isPlainRecord(parsed)) {
    return {
      documentId,
      courseName: '',
      evaluations: [],
      issues: [EvaluationPlanIssue.NO_EVALUATIONS_FOUND],
    };
  }

  const courseName = clampText(parsed.courseName);
  const rawList = Array.isArray(parsed.evaluations)
    ? parsed.evaluations.slice(0, EVALUATION_PLAN_MAX_ITEMS)
    : [];

  const parsedItems = rawList
    .filter(isPlainRecord)
    .map((item) => ({
      title: clampText(item.title),
      dateEntry: resolveDate(item.date, today),
      time: normalizeTime(item.time),
      weight: clampWeight(item.weight),
    }))
    .filter((item) => item.title.length > 0);

  // Ungraded activities are dropped, unless the plan states no weights at all.
  const weighted = parsedItems.filter((item) => item.weight !== null && item.weight > 0);
  const graded = weighted.length > 0 ? weighted : parsedItems;

  const validTimestamps = graded
    .map((item) => item.dateEntry?.ms)
    .filter((ms): ms is number => ms !== undefined);
  const medianMs = computeMedianMs(validTimestamps);

  const evaluations: ExtractedEvaluationItem[] = graded.map((item) => {
    const issues: EvaluationPlanItemIssue[] = [];
    if (!item.dateEntry) {
      issues.push(EvaluationPlanItemIssue.MISSING_DATE);
    } else if (
      medianMs !== null &&
      Math.abs(item.dateEntry.ms - medianMs) >
        EVALUATION_PLAN_MAX_DATE_RANGE_DAYS * EVALUATION_PLAN_MS_PER_DAY
    ) {
      issues.push(EvaluationPlanItemIssue.DATE_OUT_OF_RANGE);
    }
    return {
      title: item.title,
      date: item.dateEntry?.date ?? null,
      time: item.time,
      weight: item.weight,
      issues,
    };
  });

  return {
    documentId,
    courseName,
    evaluations,
    issues: computePlanIssues(evaluations),
  };
}
