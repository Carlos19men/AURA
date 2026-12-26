import { Injectable } from '@nestjs/common';
import {
  ContentBlockType,
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
} from '@prisma/client';
import { toInputJson } from '../../application/extraction/extraction-common.helpers.js';
import type { ContentNormalizationErrorCode } from '../../domain/content-normalization.types.js';
import { SyncnotesSortOrder } from '../../syncnotes.constants.js';
import { calculateOperationRetentionUntil } from '../import-worker.service.js';
import { PrismaService } from '../prisma.service.js';

/** Input payload for creating a processing material version for normalization. */
export interface CreateNormalizedVersionInput {
  materialId: string;
  versionNumber: number;
  checksum: string;
}

/** Input payload for creating a NORMALIZE processing operation. */
export interface CreateNormalizeOperationInput {
  materialId: string;
  versionId: string;
  idempotencyKey: string | null;
}

/** Block fields persisted when marking a normalized material version ready. */
export interface NormalizedBlockPersistenceInput {
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator: unknown;
}

/** Input payload for marking a NORMALIZE processing operation as failed. */
export interface MarkNormalizeOperationFailedInput {
  operationId: string;
  errorCode: ContentNormalizationErrorCode;
  errorMessage: string;
  clearIdempotencyKey: boolean;
}

/**
 * Persistence repository for content normalization workflows.
 */
@Injectable()
export class NormalizationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Exposes the underlying PrismaService for fallback collaborator construction.
   */
  get prismaService(): PrismaService {
    return this.prisma;
  }

  /**
   * Loads a study material aggregate with its owner, primary source, and versions.
   */
  findMaterialAggregate(materialId: string) {
    return this.prisma.studyMaterial.findUnique({
      where: { id: materialId },
      include: {
        owner: { select: { id: true, externalId: true } },
        sources: { orderBy: { createdAt: SyncnotesSortOrder.ASC }, take: 1 },
        versions: {
          orderBy: { versionNumber: SyncnotesSortOrder.DESC },
          include: {
            operations: { orderBy: { createdAt: SyncnotesSortOrder.DESC } },
          },
        },
      },
    });
  }

  /**
   * Loads all content blocks for a version ordered by ordinal.
   */
  findContentBlocksByVersion(versionId: string) {
    return this.prisma.contentBlock.findMany({
      where: { versionId },
      orderBy: { ordinal: SyncnotesSortOrder.ASC },
    });
  }

  /**
   * Loads the first content block of a version ordered by ordinal.
   */
  findFirstContentBlockByVersion(versionId: string) {
    return this.prisma.contentBlock.findMany({
      where: { versionId },
      orderBy: { ordinal: SyncnotesSortOrder.ASC },
      take: 1,
    });
  }

  /**
   * Loads a processing operation by its unique idempotency key.
   */
  findOperationByIdempotencyKey(idempotencyKey: string) {
    return this.prisma.processingOperation.findUnique({
      where: { idempotencyKey },
    });
  }

  /**
   * Loads a material version with its operations ordered newest-first.
   */
  findVersionWithOperations(versionId: string) {
    return this.prisma.materialVersion.findUnique({
      where: { id: versionId },
      include: {
        operations: { orderBy: { createdAt: SyncnotesSortOrder.DESC } },
      },
    });
  }

  /**
   * Creates a new material version in PROCESSING state.
   */
  createProcessingVersion(input: CreateNormalizedVersionInput) {
    return this.prisma.materialVersion.create({
      data: {
        materialId: input.materialId,
        versionNumber: input.versionNumber,
        status: MaterialVersionStatus.PROCESSING,
        checksum: input.checksum,
      },
    });
  }

  /**
   * Creates a new NORMALIZE processing operation in PROCESSING state.
   */
  createNormalizeOperation(input: CreateNormalizeOperationInput) {
    const retentionUntil = calculateOperationRetentionUntil();
    return this.prisma.processingOperation.create({
      data: {
        materialId: input.materialId,
        versionId: input.versionId,
        operationType: OperationType.NORMALIZE,
        status: OperationStatus.PROCESSING,
        idempotencyKey: input.idempotencyKey,
        startedAt: new Date(),
        retentionUntil,
      },
    });
  }

  /**
   * Marks a version READY and persists its normalized content blocks ordered by ordinal.
   */
  markVersionReadyWithBlocks(
    versionId: string,
    blocks: NormalizedBlockPersistenceInput[],
  ) {
    return this.prisma.materialVersion.update({
      where: { id: versionId },
      data: {
        status: MaterialVersionStatus.READY,
        blocks: {
          create: blocks.map((block) => ({
            ordinal: block.ordinal,
            blockType: block.blockType,
            text: block.text,
            sourceLocator: toInputJson(block.sourceLocator),
          })),
        },
      },
      include: {
        blocks: {
          orderBy: { ordinal: SyncnotesSortOrder.ASC },
        },
      },
    });
  }

  /**
   * Marks a NORMALIZE processing operation as SUCCEEDED.
   */
  markOperationSucceeded(operationId: string, completedAt: Date) {
    return this.prisma.processingOperation.update({
      where: { id: operationId },
      data: {
        status: OperationStatus.SUCCEEDED,
        completedAt,
        errorCode: null,
        errorMessage: null,
      },
    });
  }

  /**
   * Marks a material version as FAILED.
   */
  markVersionFailed(versionId: string) {
    return this.prisma.materialVersion.update({
      where: { id: versionId },
      data: { status: MaterialVersionStatus.FAILED },
    });
  }

  /**
   * Marks a NORMALIZE processing operation as FAILED with error details.
   */
  markOperationFailed(input: MarkNormalizeOperationFailedInput) {
    return this.prisma.processingOperation.update({
      where: { id: input.operationId },
      data: {
        status: OperationStatus.FAILED,
        completedAt: new Date(),
        errorCode: input.errorCode,
        errorMessage: input.errorMessage,
        ...(input.clearIdempotencyKey ? { idempotencyKey: null } : {}),
      },
    });
  }

  /**
   * Deletes a material version by id (best-effort cleanup on concurrency race).
   */
  deleteVersion(versionId: string) {
    return this.prisma.materialVersion.delete({
      where: { id: versionId },
    });
  }
}
