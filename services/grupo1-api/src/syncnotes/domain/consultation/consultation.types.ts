import type {
  MaterialStatus,
  MaterialVersionStatus,
  OperationStatus,
  SourceType,
} from '@prisma/client';
import type {
  ContentBlockRecordLike,
  MaterialSourceRecordLike,
} from '../material-content.utils.js';

/** Validated and normalized input for a consultation request. */
export interface ValidatedConsultationInput {
  question: string;
  subjectId?: string;
  periodId?: string;
  materialId?: string;
  nrc?: string;
  teacherName?: string;
  termCut?: number;
  topic?: string;
  createdFrom?: string;
  createdTo?: string;
  maxCitations: number;
  ownerId?: string;
}

/** Material version shape evaluated during extractive consultation. */
export interface ConsultationCandidateVersion {
  id: string;
  materialId: string;
  versionNumber: number;
  status: MaterialVersionStatus;
  blocks: ContentBlockRecordLike[];
}

/** Operation summary attached to a candidate material. */
export interface ConsultationCandidateOperation {
  id: string;
  status: OperationStatus;
  errorCode: string | null;
  errorMessage: string | null;
}

/** Classification of why an authorized material is unavailable. */
export type UnavailableMaterialReason =
  | 'FAILED'
  | 'PROCESSING'
  | 'NO_READY_VERSION';

/** Unavailable material entry included in warnings or errors. */
export interface UnavailableConsultationMaterial {
  materialId: string;
  title: string;
  reason: UnavailableMaterialReason;
}

/** Authorized material candidate passed to extractive consultation. */
export interface ConsultationCandidateMaterial {
  id: string;
  ownerId: string;
  subjectId: string;
  periodId: string;
  nrc?: string | null;
  teacherName?: string | null;
  termCut?: number | null;
  topic?: string | null;
  createdAt?: Date;
  title: string;
  status: MaterialStatus;
  owner: {
    id: string;
    externalId: string;
    displayName: string | null;
  };
  sources: MaterialSourceRecordLike[];
  versions: ConsultationCandidateVersion[];
  operations?: ConsultationCandidateOperation[];
}

/** Internal scoring result for a candidate content block. */
export interface ScoredCandidate {
  material: ConsultationCandidateMaterial;
  version: ConsultationCandidateVersion;
  block: ContentBlockRecordLike;
  score: number;
  blockMatches: number;
  coverage: number;
  matchedTerms: ReadonlySet<string>;
}

/** Re-export type guard helper for callers constructing material source stubs. */
export type ConsultationSourceType = SourceType;
