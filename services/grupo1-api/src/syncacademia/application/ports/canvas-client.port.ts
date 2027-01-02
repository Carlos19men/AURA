import type {
  CanvasAssignmentRaw,
  CanvasCourseRaw,
  CanvasUserProfile,
} from '../../domain/canvas.types.js';

/** Injection token for the outbound read-only Canvas HTTP client port. */
export const CANVAS_CLIENT_PORT = Symbol('CANVAS_CLIENT_PORT');

/** Typed error codes raised by Canvas HTTP client adapters. */
export const CanvasClientErrorKind = {
  UNAUTHORIZED: 'UNAUTHORIZED',
  TIMEOUT: 'TIMEOUT',
  UNSAFE_PAGINATION: 'UNSAFE_PAGINATION',
  UNAVAILABLE: 'UNAVAILABLE',
} as const;

export type CanvasClientErrorKind =
  (typeof CanvasClientErrorKind)[keyof typeof CanvasClientErrorKind];

/** Error raised by CanvasClientPort without embedding tokens or raw responses. */
export class CanvasClientError extends Error {
  constructor(readonly kind: CanvasClientErrorKind, message: string) {
    super(message);
    this.name = 'CanvasClientError';
  }
}

/** Read-only Canvas API client port (GET requests only). */
export interface CanvasClientPort {
  getSelf(token: string): Promise<CanvasUserProfile>;
  getActiveCourses(token: string): Promise<CanvasCourseRaw[]>;
  getCourseAssignments(
    token: string,
    courseId: string,
  ): Promise<CanvasAssignmentRaw[]>;
}
