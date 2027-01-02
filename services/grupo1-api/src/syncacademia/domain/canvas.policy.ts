import { CanvasDefaults } from '../canvas.constants.js';
import type {
  CanvasAssignmentRaw,
  CanvasCourseRaw,
  NormalizedCanvasAssignment,
} from './canvas.types.js';

const LINK_NEXT_PATTERN = /<([^>]+)>\s*;\s*rel\s*=\s*"?next"?/i;

/**
 * Extracts the `rel="next"` URL from a Canvas HTTP Link header and verifies
 * that it stays on the exact same origin as the configured Canvas base URL.
 */
export function extractSameOriginNextLink(
  linkHeader: string | null,
  allowedOrigin: string,
): { nextUrl: string | null; rejected: boolean } {
  if (!linkHeader) {
    return { nextUrl: null, rejected: false };
  }

  const match = LINK_NEXT_PATTERN.exec(linkHeader);
  if (!match) {
    return { nextUrl: null, rejected: false };
  }

  const candidate = match[1].trim();
  try {
    const parsed = new URL(candidate);
    if (parsed.origin !== allowedOrigin) {
      return { nextUrl: null, rejected: true };
    }
    return { nextUrl: parsed.toString(), rejected: false };
  } catch {
    return { nextUrl: null, rejected: true };
  }
}

/**
 * Normalizes raw Canvas assignments for a course, keeping only published items
 * with a valid `due_at` timestamp.
 */
export function normalizeCanvasAssignments(
  course: CanvasCourseRaw,
  rawAssignments: readonly CanvasAssignmentRaw[],
): NormalizedCanvasAssignment[] {
  const courseId = String(course.id);
  const courseName = (course.name ?? '').trim() || courseId;
  const result: NormalizedCanvasAssignment[] = [];

  for (const item of rawAssignments) {
    if (item.published === false) {
      continue;
    }
    if (!item.due_at) {
      continue;
    }

    const dueAt = new Date(item.due_at);
    if (Number.isNaN(dueAt.getTime())) {
      continue;
    }

    const title = (item.name ?? '').trim() || String(item.id);
    const pointsPossible =
      typeof item.points_possible === 'number' &&
      Number.isFinite(item.points_possible)
        ? item.points_possible
        : null;

    result.push({
      canvasCourseId: courseId,
      canvasCourseName: courseName,
      canvasAssignmentId: String(item.id),
      title,
      dueAt,
      pointsPossible,
      htmlUrl: typeof item.html_url === 'string' ? item.html_url : null,
      submissionTypes: Array.isArray(item.submission_types)
        ? item.submission_types.filter((t) => typeof t === 'string')
        : [],
      published: true,
    });
  }

  return result;
}

/** Builds a stable Evaluation ID for a synced Canvas assignment. */
export function buildCanvasEvaluationId(
  canvasCourseId: string,
  canvasAssignmentId: string,
): string {
  return `canvas:${canvasCourseId}:${canvasAssignmentId}`;
}

/** Builds a stable default courseOfferingId from a Canvas course ID. */
export function buildCanvasCourseOfferingId(canvasCourseId: string): string {
  return `canvas-course-${canvasCourseId}`;
}

/** Returns the default evaluation kind for a Canvas assignment. */
export function resolveCanvasEvaluationKind(): string {
  return CanvasDefaults.DEFAULT_KIND;
}
