import { Injectable } from '@nestjs/common';
import {
  ContentBlockType,
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
} from '@prisma/client';
import { toInputJson } from '../../application/extraction/extraction-common.helpers.js';
import { SyncnotesSortOrder } from '../../syncnotes.constants.js';
import { calculateOperationRetentionUntil } from '../import-worker.service.js';
import { PrismaService } from '../prisma.service.js';

/** Input payload for creating a processing material version. */
export interface CreateProcessingVersionInput {
  materialId: string;
  versionNumber: number;
  checksum: string | null;
}

/** Input payload for creating an extract processing operation. */
export interface CreateExtractOperationInput {
  materialId: string;
  versionId: string;
}

/** Block fields persisted when marking a material version ready. */
export interface ExtractionBlockPersistenceInput {
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator: unknown;
}

/**
 * Persistence repository for PDF and XLSX material extraction workflows.
 */
@Injectable()
export class ExtractionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Loads a study material with its owner, oldest source, and latest version number.
   */
  findMaterialForExtraction(materialId: string) {
    return this.prisma.studyMaterial.findUnique({
      where: { id: materialId },
      include: {
        owner: { select: { id: true, externalId: true } },
        sources: { orderBy: { createdAt: SyncnotesSortOrder.ASC }, take: 1 },
        versions: {
          orderBy: { versionNumber: SyncnotesSortOrder.DESC },
          take: 1,
          select: { versionNumber: true },
        },
      },
    });
  }

  /**
   * Creates a new material version in PROCESSING state.
   */
  createProcessingVersion(input: CreateProcessingVersionInput) {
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
   * Creates a new EXTRACT processing operation in PROCESSING state.
   */
  createExtractOperation(input: CreateExtractOperationInput) {
    return this.prisma.processingOperation.create({
      data: {
        materialId: input.materialId,
        versionId: input.versionId,
        operationType: OperationType.EXTRACT,
        status: OperationStatus.PROCESSING,
        startedAt: new Date(),
        retentionUntil: calculateOperationRetentionUntil(),
      },
    });
  }

  /**
   * Marks a version READY and persists its extracted content blocks ordered by ordinal.
   */
  markVersionReadyWithBlocks(
    versionId: string,
    blocks: ExtractionBlockPersistenceInput[],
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
        blocks: { orderBy: { ordinal: SyncnotesSortOrder.ASC } },
      },
    });
  }

  /**
   * Marks an extract processing operation as SUCCEEDED.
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
   * Marks an extract processing operation as FAILED with error details.
   */
  markOperationFailed(
    operationId: string,
    errorCode: string,
    errorMessage: string,
  ) {
    return this.prisma.processingOperation.update({
      where: { id: operationId },
      data: {
        status: OperationStatus.FAILED,
        completedAt: new Date(),
        errorCode,
        errorMessage,
      },
    });
  }
}
