import type { CanvasConnectionStatus } from '../canvas.constants.js';

/** Persisted Canvas connection row (without exposing plaintext token). */
export interface PersistedCanvasConnection {
  id: string;
  ownerExternalId: string;
  encryptedToken: string;
  canvasUserId: string;
  canvasUserName: string | null;
  lastSyncedAt: Date | null;
  lastSyncError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Normalized Canvas assignment ready for per-user upsert. */
export interface NormalizedCanvasAssignment {
  canvasCourseId: string;
  canvasCourseName: string;
  canvasAssignmentId: string;
  title: string;
  dueAt: Date;
  pointsPossible: number | null;
  htmlUrl: string | null;
  submissionTypes: string[];
  published: boolean;
}

/** Persisted Canvas assignment record scoped to a single user. */
export interface PersistedCanvasAssignment {
  id: string;
  connectionId: string;
  ownerExternalId: string;
  canvasCourseId: string;
  canvasCourseName: string;
  canvasAssignmentId: string;
  title: string;
  dueAt: Date;
  pointsPossible: number | null;
  htmlUrl: string | null;
  submissionTypes: string[];
  published: boolean;
  syncedAt: Date;
}

/** Public status payload returned by GET /integraciones/canvas/estado. */
export interface CanvasStatusData {
  status: CanvasConnectionStatus;
  canvasUserId: string | null;
  canvasUserName: string | null;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
}

/** Public result payload returned by POST /integraciones/canvas/sincronizacion. */
export interface CanvasSyncResultData {
  status: CanvasConnectionStatus;
  syncedCourses: number;
  upsertedAssignments: number;
  removedAssignments: number;
  syncedAt: string;
}

/** Standard `{ data, meta }` envelope for Canvas endpoints. */
export interface CanvasEnvelope<T> {
  data: T;
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

/** Raw Canvas user profile returned by GET /api/v1/users/self. */
export interface CanvasUserProfile {
  id: number | string;
  name?: string | null;
}

/** Raw Canvas course returned by GET /api/v1/courses. */
export interface CanvasCourseRaw {
  id: number | string;
  name?: string | null;
}

/** Raw Canvas assignment returned by GET /api/v1/courses/:id/assignments. */
export interface CanvasAssignmentRaw {
  id: number | string;
  name?: string | null;
  due_at?: string | null;
  points_possible?: number | null;
  html_url?: string | null;
  submission_types?: string[];
  published?: boolean;
}
