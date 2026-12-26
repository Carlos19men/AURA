import type {
  ContentBlockType,
  MaterialStatus,
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
  Prisma,
} from '@prisma/client';

/** Minimal processing operation record loaded alongside a material version. */
export interface LoadedOperationSummary {
  id: string;
  materialId: string;
  versionId: string | null;
  operationType: OperationType;
  status: OperationStatus;
  idempotencyKey: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: Date;
}

/** Material version summary including its operations ordered newest-first. */
export interface LoadedVersionSummary {
  id: string;
  materialId: string;
  versionNumber: number;
  status: MaterialVersionStatus;
  checksum: string | null;
  operations: LoadedOperationSummary[];
}

/** Content block row loaded from Prisma for normalization or hydration. */
export interface LoadedBlockRow {
  id: string;
  versionId: string;
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator: Prisma.JsonValue;
}

/** Study material aggregate loaded with owner, primary source, and versions. */
export interface LoadedMaterialRecord {
  id: string;
  ownerId: string;
  subjectId: string;
  periodId: string;
  title: string;
  status: MaterialStatus;
  owner: {
    id: string;
    externalId: string;
  };
  sources: Array<{
    id: string;
    reference: string | null;
    label: string | null;
    metadata: Prisma.JsonValue | null;
  }>;
  versions: LoadedVersionSummary[];
}
