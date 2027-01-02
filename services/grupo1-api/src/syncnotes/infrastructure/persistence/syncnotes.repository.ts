import { Injectable } from '@nestjs/common';
import {
  MaterialStatus,
  OperationStatus,
  OperationType,
  Prisma,
  SourceType,
} from '@prisma/client';
import { PrismaService } from '../prisma.service.js';

/** Input payload for creating a study material with its source and ingest operation. */
export interface CreateImportedMaterialInput {
  ownerId: string;
  subjectId: string;
  periodId: string;
  nrc?: string | null;
  teacherName?: string | null;
  termCut?: number | null;
  topic?: string | null;
  title: string;
  visibility: Prisma.StudyMaterialCreateInput['visibility'];
  documentId: string;
  format: string;
  sourceMetadata: Prisma.InputJsonValue;
  retentionUntil: Date;
  idempotencyKey: string | null;
}

/** Input payload for atomically retiring a study material. */
export interface AtomicRetireMaterialInput {
  materialId: string;
  ownerId: string;
  expectedVersion: number;
}

const ACTIVE_IMPORT_OPERATION_STATUSES: OperationStatus[] = [
  OperationStatus.QUEUED,
  OperationStatus.PROCESSING,
  OperationStatus.SUCCEEDED,
];

/** pgvector's text input format. */
function toVector(values: readonly number[]): string {
  return `[${values.join(',')}]`;
}

/**
 * Persistence repository for SyncNotes core read, import, consultation, and retirement queries.
 */
@Injectable()
export class SyncnotesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns whether the underlying Prisma client supports processingOperation.findUnique. */
  canFindOperationByIdempotencyKey(): boolean {
    return typeof this.prisma.processingOperation?.findUnique === 'function';
  }

  /** Returns whether the underlying Prisma client supports processingOperation.updateMany. */
  canReleaseOperationIdempotencyKey(): boolean {
    return typeof this.prisma.processingOperation?.updateMany === 'function';
  }

  /** Returns whether the underlying Prisma client supports studyMaterial.findFirst. */
  canFindActiveImportByOwnerAndDocument(): boolean {
    return typeof this.prisma.studyMaterial?.findFirst === 'function';
  }

  /** Finds a source by its external reference along with its owning material ownerId. */
  findSourceWithMaterialOwner(reference: string) {
    return this.prisma.source.findFirst({
      where: { reference },
      include: { material: { select: { ownerId: true } } },
    });
  }

  /**
   * Finds the latest non-revoked material for an owner and documentId whose ingest
   * operation is queued, processing, or succeeded.
   */
  findActiveImportByOwnerAndDocument(ownerId: string, documentId: string) {
    return this.prisma.studyMaterial.findFirst({
      where: {
        ownerId,
        status: { not: MaterialStatus.REVOKED },
        sources: {
          some: { reference: documentId },
        },
        operations: {
          some: {
            operationType: OperationType.INGEST,
            status: { in: ACTIVE_IMPORT_OPERATION_STATUSES },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        operations: {
          where: {
            operationType: OperationType.INGEST,
            status: { in: ACTIVE_IMPORT_OPERATION_STATUSES },
          },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });
  }

  /** Creates a study material with an initial EXTERNAL_REFERENCE source and QUEUED ingest op. */
  createImportedMaterial(input: CreateImportedMaterialInput) {
    return this.prisma.studyMaterial.create({
      data: {
        ownerId: input.ownerId,
        subjectId: input.subjectId,
        periodId: input.periodId,
        ...(input.nrc !== undefined ? { nrc: input.nrc } : {}),
        ...(input.teacherName !== undefined ? { teacherName: input.teacherName } : {}),
        ...(input.termCut !== undefined ? { termCut: input.termCut } : {}),
        ...(input.topic !== undefined ? { topic: input.topic } : {}),
        title: input.title,
        visibility: input.visibility,
        status: MaterialStatus.ACTIVE,
        sources: {
          create: {
            sourceType: SourceType.EXTERNAL_REFERENCE,
            reference: input.documentId,
            label: input.format,
            metadata: input.sourceMetadata,
          },
        },
        operations: {
          create: {
            operationType: OperationType.INGEST,
            status: OperationStatus.QUEUED,
            retentionUntil: input.retentionUntil,
            ...(input.idempotencyKey !== null
              ? { idempotencyKey: input.idempotencyKey }
              : {}),
          },
        },
      },
      include: { operations: true },
    });
  }

  /** Finds a processing operation by idempotency key with its material and oldest source. */
  findOperationWithMaterialSourceByIdempotencyKey(idempotencyKey: string) {
    return this.prisma.processingOperation.findUnique({
      where: { idempotencyKey },
      include: {
        material: {
          include: {
            sources: {
              orderBy: { createdAt: 'asc' },
              take: 1,
            },
          },
        },
      },
    });
  }

  /** Finds a processing operation by idempotency key with minimal status metadata. */
  findOperationSummaryByIdempotencyKey(idempotencyKey: string) {
    return this.prisma.processingOperation.findUnique({
      where: { idempotencyKey },
      select: {
        id: true,
        status: true,
        createdAt: true,
      },
    });
  }

  /** Releases an expired idempotency key from a processing operation. */
  releaseOperationIdempotencyKey(operationId: string, idempotencyKey: string) {
    return this.prisma.processingOperation.updateMany({
      where: {
        id: operationId,
        idempotencyKey,
      },
      data: {
        idempotencyKey: null,
      },
    });
  }

  /** Lists study materials matching a prebuilt filter with owner, primary source, and version. */
  findMaterialsPage(
    where: Prisma.StudyMaterialWhereInput,
    orderBy: Prisma.StudyMaterialOrderByWithRelationInput[],
    take: number,
  ) {
    return this.prisma.studyMaterial.findMany({
      where,
      orderBy,
      take,
      include: {
        owner: {
          select: {
            id: true,
            externalId: true,
            displayName: true,
          },
        },
        sources: {
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: {
            id: true,
            sourceType: true,
            reference: true,
            label: true,
            metadata: true,
          },
        },
        versions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
          select: {
            versionNumber: true,
            status: true,
          },
        },
      },
    });
  }

  /** Loads all sources for a material ordered by ascending creation time. */
  findSourcesByMaterial(materialId: string) {
    return this.prisma.source.findMany({
      where: { materialId },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Loads all versions for a material with block counts ordered newest-first. */
  findVersionsWithBlockCounts(materialId: string) {
    return this.prisma.materialVersion.findMany({
      where: { materialId },
      orderBy: { versionNumber: 'desc' },
      include: {
        _count: {
          select: { blocks: true },
        },
      },
    });
  }

  /** Loads materials with full version blocks and latest operation for extractive consultation. */
  findMaterialsForConsultation(where: Prisma.StudyMaterialWhereInput) {
    return this.prisma.studyMaterial.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: {
        owner: {
          select: {
            id: true,
            externalId: true,
            displayName: true,
          },
        },
        sources: {
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: {
            id: true,
            sourceType: true,
            reference: true,
            label: true,
            metadata: true,
            createdAt: true,
          },
        },
        versions: {
          orderBy: { versionNumber: 'desc' },
          include: {
            blocks: {
              orderBy: { ordinal: 'asc' },
            },
          },
        },
        operations: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            status: true,
            errorCode: true,
            errorMessage: true,
          },
        },
      },
    });
  }

  /** Persists embedding vectors for a batch of content blocks. */
  async updateContentBlockEmbeddings(
    updates: readonly { id: string; embedding: number[] }[],
  ): Promise<void> {
    if (updates.length === 0) {
      return;
    }
    await this.prisma.$transaction(
      updates.map(
        (update) => this.prisma.$executeRaw`
          UPDATE content_blocks SET embedding = ${toVector(update.embedding)}::vector
          WHERE id = ${update.id}::uuid`,
      ),
    );
  }

  /** Cosine similarity, computed by pgvector, for the blocks already indexed. */
  async findContentBlockSimilarities(
    blockIds: readonly string[],
    queryVector: readonly number[],
  ): Promise<Map<string, number>> {
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; similarity: number }>
    >`
      SELECT id, 1 - (embedding <=> ${toVector(queryVector)}::vector) AS similarity
      FROM content_blocks
      WHERE id = ANY(${[...blockIds]}::uuid[]) AND embedding IS NOT NULL`;
    return new Map(rows.map((row) => [row.id, row.similarity]));
  }

  /** Loads version numbers and block counts for retirement concurrency checks. */
  findVersionSummariesForRetirement(materialId: string) {
    return this.prisma.materialVersion.findMany({
      where: { materialId },
      orderBy: { versionNumber: 'desc' },
      select: {
        id: true,
        versionNumber: true,
        _count: {
          select: { blocks: true },
        },
      },
    });
  }

  /** Loads source references for a material ordered by ascending creation time. */
  findSourceReferencesByMaterial(materialId: string) {
    return this.prisma.source.findMany({
      where: { materialId },
      orderBy: { createdAt: 'asc' },
      select: { reference: true },
    });
  }

  /** Counts explicit material permissions associated with a material. */
  countPermissionsByMaterial(materialId: string) {
    return this.prisma.materialPermission.count({
      where: { materialId },
    });
  }

  /** Counts processing operations associated with a material. */
  countOperationsByMaterial(materialId: string) {
    return this.prisma.processingOperation.count({
      where: { materialId },
    });
  }

  /** Atomically transitions an owner's material to REVOKED if no newer version exists. */
  retireMaterialAtomically(input: AtomicRetireMaterialInput) {
    return this.prisma.studyMaterial.updateMany({
      where: {
        id: input.materialId,
        ownerId: input.ownerId,
        status: { not: MaterialStatus.REVOKED },
        versions: {
          none: {
            versionNumber: { gt: input.expectedVersion },
          },
        },
      },
      data: {
        status: MaterialStatus.REVOKED,
      },
    });
  }

  /** Loads a material's persisted retirement status, retention date, and latest version. */
  findMaterialRetirementState(materialId: string) {
    return this.prisma.studyMaterial.findUnique({
      where: { id: materialId },
      select: {
        id: true,
        status: true,
        retentionUntil: true,
        updatedAt: true,
        versions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
          select: { versionNumber: true },
        },
      },
    });
  }
}
