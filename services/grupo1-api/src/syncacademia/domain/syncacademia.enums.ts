/** Execution mode of the actor identity resolution adapter. */
export const AuthContextMode = {
  LOCAL_DOUBLE: 'local_double',
  PLATFORM_AUTH: 'platform_auth',
} as const;

export type AuthContextMode =
  (typeof AuthContextMode)[keyof typeof AuthContextMode];

/** Execution mode of the document storage adapter. */
export const StorageMode = {
  LOCAL_DOUBLE: 'local_double',
  PLATFORM_STORAGE: 'platform_storage',
} as const;

export type StorageMode = (typeof StorageMode)[keyof typeof StorageMode];

/** Permission scopes recognized by SyncAcademia endpoints. */
export const SyncacademiaScope = {
  READ: 'syncacademia:read',
  WRITE: 'syncacademia:write',
  ADMIN: 'syncacademia:admin',
} as const;

export type SyncacademiaScope =
  (typeof SyncacademiaScope)[keyof typeof SyncacademiaScope];

/** Authorized business purposes for SyncAcademia schedule imports. */
export const ScheduleImportPurpose = {
  ACADEMIC_SCHEDULE_IMPORT: 'academic_schedule_import',
} as const;

export type ScheduleImportPurpose =
  (typeof ScheduleImportPurpose)[keyof typeof ScheduleImportPurpose];

/** Public operation statuses exposed by the accepted schedule import response. */
export const ScheduleOperationResponseStatus = {
  QUEUED: 'queued',
  PROCESSING: 'processing',
} as const;

export type ScheduleOperationResponseStatus =
  (typeof ScheduleOperationResponseStatus)[keyof typeof ScheduleOperationResponseStatus];

/** Public resource kinds exposed by the SyncAcademia resource catalog. */
export const ResourceKind = {
  LABORATORY: 'laboratory',
  LIBRARY: 'library',
  STUDY_ROOM: 'study_room',
} as const;

export type ResourceKind = (typeof ResourceKind)[keyof typeof ResourceKind];

/** Public reference kinds supported by administrative reference endpoints. */
export const ReferenceKind = {
  RESOURCE: 'resource',
  EVALUATION: 'evaluation',
  ACADEMIC_DATE: 'academic_date',
} as const;

export type ReferenceKind = (typeof ReferenceKind)[keyof typeof ReferenceKind];

/** Verification scope recorded on SyncAcademia reference sources. */
export const ValidationScope = {
  PROJECT_REVIEW: 'project_review',
  INSTITUTIONAL_DOCUMENT: 'institutional_document',
} as const;

export type ValidationScope =
  (typeof ValidationScope)[keyof typeof ValidationScope];
