import type {
  NormalizedCanvasAssignment,
  PersistedCanvasAssignment,
  PersistedCanvasConnection,
} from '../../domain/canvas.types.js';

/** Injection token for the Canvas integration persistence repository. */
export const CANVAS_REPOSITORY_PORT = Symbol('CANVAS_REPOSITORY_PORT');

/** Input for creating or updating a user's Canvas connection. */
export interface UpsertCanvasConnectionInput {
  ownerExternalId: string;
  encryptedToken: string;
  canvasUserId: string;
  canvasUserName: string | null;
}

/** Input for atomically replacing synced assignments for a user connection. */
export interface SyncCanvasAssignmentsInput {
  connectionId: string;
  ownerExternalId: string;
  assignments: readonly NormalizedCanvasAssignment[];
  syncedAt: Date;
}

/** Result returned after upserting and pruning Canvas assignments. */
export interface SyncCanvasAssignmentsResult {
  upsertedCount: number;
  removedCount: number;
}

/** Strictly per-user persistence port for Canvas connections and assignments. */
export interface CanvasRepositoryPort {
  findConnectionByOwner(
    ownerExternalId: string,
  ): Promise<PersistedCanvasConnection | null>;

  upsertConnection(
    input: UpsertCanvasConnectionInput,
  ): Promise<PersistedCanvasConnection>;

  deleteConnectionByOwner(ownerExternalId: string): Promise<boolean>;

  recordSyncError(ownerExternalId: string, errorCode: string): Promise<void>;

  syncAssignments(
    input: SyncCanvasAssignmentsInput,
  ): Promise<SyncCanvasAssignmentsResult>;

  findAssignmentsInInterval(
    ownerExternalId: string,
    from: Date,
    to: Date,
  ): Promise<PersistedCanvasAssignment[]>;
}
