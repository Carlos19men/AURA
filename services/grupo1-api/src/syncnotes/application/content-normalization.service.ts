import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ContentBlockType,
  MaterialVersionStatus,
  OperationStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../infrastructure/prisma.service.js';
import { MaterialAccessService } from './material-access.service.js';
import { calculateOperationRetentionUntil } from '../infrastructure/import-worker.service.js';
import {
  countMeaningfulChars,
  normalizeExtractedBlocks,
  normalizeExtractionOutput,
} from '../domain/content-normalizer.js';
import {
  INSUFFICIENT_CONTENT_ERROR_CODES,
  NORMALIZATION_SCHEMA_VERSION,
} from '../domain/content-normalization.types.js';
import type {
  ContentNormalizationErrorCode,
  ContentNormalizationStatus,
  GetNormalizedFragmentsInput,
  MaterialNormalizationResult,
  NormalizationOptions,
  NormalizeBlocksInput,
  NormalizedBlockKind,
  NormalizedFragmentsView,
  NormalizedPdfSourceLocator,
  NormalizedSourceFormat,
  NormalizedSourceLocator,
  NormalizedXlsxSourceLocator,
  NormalizeExtractionResultInput,
  NormalizeMaterialVersionInput,
  PersistedNormalizedFragment,
  RawContentNormalizationResult,
  SupportedExtractionResult,
} from '../domain/content-normalization.types.js';
import type { XlsxFormulaPolicy } from '../domain/xlsx-extraction.types.js';
import {
  SyncnotesDomainEventPublisherService,
  safePublishSyncnotesEvent,
} from '../infrastructure/domain-event-publisher.service.js';
import {
  SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
  type SyncnotesDomainEventPublisher,
} from '../domain/domain-events.types.js';
import { resolveSyncnotesCorrelationId } from '../domain/domain-events.utils.js';
import {
  SYNCNOTES_CLOCK,
  SYSTEM_SYNCNOTES_CLOCK,
  type SyncnotesClock,
} from '../infrastructure/syncnotes.config.js';

const MAX_ERROR_MESSAGE_LENGTH = 500;

interface LoadedOperationSummary {
  id: string;
  materialId: string;
  versionId: string | null;
  operationType: 'INGEST' | 'EXTRACT' | 'NORMALIZE';
  status: OperationStatus;
  idempotencyKey: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: Date;
}

interface LoadedVersionSummary {
  id: string;
  materialId: string;
  versionNumber: number;
  status: MaterialVersionStatus;
  checksum: string | null;
  operations: LoadedOperationSummary[];
}

interface LoadedBlockRow {
  id: string;
  versionId: string;
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator: Prisma.JsonValue;
}

interface LoadedMaterialRecord {
  id: string;
  ownerId: string;
  subjectId: string;
  periodId: string;
  title: string;
  status: 'ACTIVE' | 'ARCHIVED' | 'REVOKED';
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

@Injectable()
export class ContentNormalizationService {
  private readonly logger = new Logger(ContentNormalizationService.name);
  private readonly access: MaterialAccessService;
  private readonly clock: SyncnotesClock;
  private readonly eventPublisher: SyncnotesDomainEventPublisher;

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    materialAccess?: MaterialAccessService,
    @Optional()
    @Inject(SYNCNOTES_DOMAIN_EVENT_PUBLISHER)
    eventPublisher?: SyncnotesDomainEventPublisher,
    @Optional()
    @Inject(SYNCNOTES_CLOCK)
    clock?: SyncnotesClock,
  ) {
    this.access = materialAccess ?? new MaterialAccessService(this.prisma);
    this.clock = clock ?? SYSTEM_SYNCNOTES_CLOCK;
    this.eventPublisher =
      eventPublisher ??
      new SyncnotesDomainEventPublisherService(undefined, this.clock);
  }

  /**
   * Pure, decoupled normalization without database side effects.
   */
  normalizeContent(
    input: SupportedExtractionResult | NormalizeBlocksInput,
    options?: NormalizationOptions,
  ): RawContentNormalizationResult {
    if (isNormalizeBlocksInput(input)) {
      return normalizeExtractedBlocks({
        ...input,
        options: options ? { ...input.options, ...options } : input.options,
      });
    }
    return normalizeExtractionOutput(input, options);
  }

  /**
   * Normalizes an existing persisted PDF or XLSX extraction `MaterialVersion`
   * into a new non-overwriting normalized `MaterialVersion` with typed
   * `ContentBlock` fragments and a `NORMALIZE` `ProcessingOperation`.
   */
  async normalizeMaterialVersion(
    input: NormalizeMaterialVersionInput,
  ): Promise<MaterialNormalizationResult> {
    const material = await this.loadValidatedMaterial(
      input.materialId,
      input.ownerId,
      true,
    );
    const explicitIdempotencyKey = validateOptionalIdempotencyKey(
      input.idempotencyKey,
    );

    const resolvedSource = await this.resolveSourceVersion(material, input);

    // If the caller targeted an already-normalized version (or the material
    // only has a normalized version and forceNewVersion is not set), return it
    // directly without creating duplicates.
    if (resolvedSource.alreadyNormalized) {
      return this.buildResultFromExistingNormalizedVersion({
        material,
        version: resolvedSource.version,
        deduplicated: true,
        fallbackFormat: resolveMaterialSourceFormat(material.sources[0]),
      });
    }

    const sourceVersion = resolvedSource.version;
    if (sourceVersion.status === 'PROCESSING') {
      throw new ConflictException({
        code: 'SOURCE_VERSION_PROCESSING',
        message:
          'Source extraction version is still processing and cannot be normalized yet',
      });
    }

    const sourceBlocks = await this.prisma.contentBlock.findMany({
      where: { versionId: sourceVersion.id },
      orderBy: { ordinal: 'asc' },
    });

    const format = resolveVersionFormat(sourceBlocks, material.sources[0]);
    if (!format) {
      throw new UnprocessableEntityException({
        code: 'NORMALIZATION_UNSUPPORTED_SOURCE',
        message:
          'Unable to determine a supported source format (pdf or xlsx) for normalization',
      });
    }

    const documentId =
      input.options?.documentId !== undefined
        ? input.options.documentId
        : (material.sources[0]?.reference?.trim() ?? null);
    const declaredLanguage = extractDeclaredLanguage(
      material.sources[0]?.metadata,
    );

    const normalizationOptions: NormalizationOptions = {
      ...input.options,
      documentId,
      subjectId: input.options?.subjectId ?? material.subjectId,
      periodId: input.options?.periodId ?? material.periodId,
      defaultLanguage:
        input.options?.defaultLanguage !== undefined
          ? input.options.defaultLanguage
          : declaredLanguage,
    };

    let rawNorm: RawContentNormalizationResult;
    if (sourceVersion.status === 'FAILED') {
      const extractOp = findLatestOperationByType(
        sourceVersion.operations,
        'EXTRACT',
      );
      const upstreamCode =
        (extractOp?.errorCode as ContentNormalizationErrorCode | null) ??
        'NORMALIZATION_SOURCE_FAILED';
      const upstreamMessage =
        extractOp?.errorMessage ??
        'Source extraction version failed and produced no blocks';
      const isInsufficient = INSUFFICIENT_CONTENT_ERROR_CODES.has(upstreamCode);

      rawNorm = normalizeExtractedBlocks({
        format,
        blocks: [],
        options: normalizationOptions,
        upstreamStatus: isInsufficient ? 'insufficient_content' : 'failed',
        upstreamError: {
          code: upstreamCode,
          message: upstreamMessage,
        },
        upstreamRequiresReview: isInsufficient,
      });
    } else {
      rawNorm = normalizeExtractedBlocks({
        format,
        blocks: sourceBlocks,
        options: normalizationOptions,
        upstreamStatus: 'extracted',
      });
    }

    return this.persistOrDeduplicateNormalization({
      material,
      rawNorm,
      sourceVersionId: sourceVersion.id,
      sourceVersionNumber: sourceVersion.versionNumber,
      documentId,
      explicitIdempotencyKey,
      forceNewVersion: Boolean(input.forceNewVersion),
      correlationId: input.correlationId,
    });
  }

  /**
   * Normalizes an existing in-memory PDF or XLSX extraction result (SN-07 or
   * SN-08) and persists normalized fragments as a new `MaterialVersion` without
   * overwriting previous versions.
   */
  async normalizeExtractionResult(
    input: NormalizeExtractionResultInput,
  ): Promise<MaterialNormalizationResult> {
    const material = await this.loadValidatedMaterial(
      input.materialId,
      input.ownerId,
      true,
    );
    const explicitIdempotencyKey = validateOptionalIdempotencyKey(
      input.idempotencyKey,
    );

    const extraction = input.extractionResult;
    if (
      'materialId' in extraction &&
      typeof extraction.materialId === 'string' &&
      extraction.materialId !== material.id
    ) {
      throw new UnprocessableEntityException({
        code: 'MATERIAL_MISMATCH',
        message:
          'Extraction result materialId does not match the target study material',
      });
    }

    const sourceVersionId =
      input.sourceVersionId ??
      ('versionId' in extraction ? extraction.versionId : null);
    const sourceVersionNumber =
      input.sourceVersionNumber ??
      ('versionNumber' in extraction ? extraction.versionNumber : null);

    if (sourceVersionId !== null) {
      if (!isUuid(sourceVersionId)) {
        throw new NotFoundException({
          code: 'SOURCE_VERSION_NOT_FOUND',
          message: 'Source extraction version was not found',
        });
      }
      const matched = material.versions.find(
        (version) => version.id === sourceVersionId,
      );
      if (!matched) {
        throw new NotFoundException({
          code: 'SOURCE_VERSION_NOT_FOUND',
          message: 'Source extraction version does not belong to this material',
        });
      }
    }

    const documentId =
      input.options?.documentId !== undefined
        ? input.options.documentId
        : 'documentId' in extraction && typeof extraction.documentId === 'string'
          ? extraction.documentId
          : (material.sources[0]?.reference?.trim() ?? null);
    const declaredLanguage = extractDeclaredLanguage(
      material.sources[0]?.metadata,
    );

    const normalizationOptions: NormalizationOptions = {
      ...input.options,
      documentId,
      subjectId: input.options?.subjectId ?? material.subjectId,
      periodId: input.options?.periodId ?? material.periodId,
      defaultLanguage:
        input.options?.defaultLanguage !== undefined
          ? input.options.defaultLanguage
          : declaredLanguage,
    };

    const rawNorm = normalizeExtractionOutput(extraction, normalizationOptions);

    return this.persistOrDeduplicateNormalization({
      material,
      rawNorm,
      sourceVersionId,
      sourceVersionNumber,
      documentId,
      explicitIdempotencyKey,
      forceNewVersion: Boolean(input.forceNewVersion),
      correlationId: input.correlationId,
    });
  }

  /**
   * Internal service method to inspect persisted normalized fragments and their
   * locators for a study material / version. Does not expose public query or
   * answer endpoints.
   */
  async getNormalizedFragments(
    input: GetNormalizedFragmentsInput,
  ): Promise<NormalizedFragmentsView> {
    const authorized = await this.access.authorizeMaterialRead(
      input.materialId,
      {
        actorId: input.actorId,
        ownerId: input.ownerId,
        scopes: input.scopes,
      },
    );

    const material = (await this.prisma.studyMaterial.findUnique({
      where: { id: authorized.material.id },
      include: {
        owner: {
          select: {
            id: true,
            externalId: true,
          },
        },
        sources: {
          orderBy: { createdAt: 'asc' },
          take: 1,
        },
        versions: {
          orderBy: { versionNumber: 'desc' },
          include: {
            operations: {
              orderBy: { createdAt: 'desc' },
            },
          },
        },
      },
    })) as LoadedMaterialRecord | null;

    if (!material) {
      throw new NotFoundException({
        code: 'MATERIAL_NOT_FOUND',
        message: 'Study material was not found',
      });
    }

    let targetVersion: LoadedVersionSummary | undefined;

    if (input.versionId !== undefined) {
      const normalizedVersionId = input.versionId.trim();
      if (!isUuid(normalizedVersionId)) {
        throw new NotFoundException({
          code: 'NORMALIZED_VERSION_NOT_FOUND',
          message: 'Normalized material version was not found',
        });
      }
      targetVersion = material.versions.find(
        (version) => version.id === normalizedVersionId,
      );
    } else if (input.versionNumber !== undefined) {
      if (
        !Number.isInteger(input.versionNumber) ||
        input.versionNumber <= 0
      ) {
        throw new NotFoundException({
          code: 'NORMALIZED_VERSION_NOT_FOUND',
          message: 'Normalized material version was not found',
        });
      }
      targetVersion = material.versions.find(
        (version) => version.versionNumber === input.versionNumber,
      );
    } else {
      targetVersion = material.versions.find(
        (version) =>
          version.status === 'READY' && isVersionMarkedNormalized(version),
      );
    }

    if (!targetVersion) {
      throw new NotFoundException({
        code: 'NORMALIZED_VERSION_NOT_FOUND',
        message: 'No normalized version was found for this study material',
      });
    }

    const blocks = await this.prisma.contentBlock.findMany({
      where: { versionId: targetVersion.id },
      orderBy: { ordinal: 'asc' },
    });

    const fallbackFormat = resolveVersionFormat(blocks, material.sources[0]);
    const fragments = blocks.map((block) =>
      hydratePersistedFragment(
        block,
        material,
        targetVersion.versionNumber,
        fallbackFormat ?? 'pdf',
      ),
    );

    const firstLocator = fragments[0]?.sourceLocator;
    return {
      materialId: material.id,
      subjectId: material.subjectId,
      periodId: material.periodId,
      versionId: targetVersion.id,
      versionNumber: targetVersion.versionNumber,
      versionStatus: targetVersion.status,
      sourceVersionId: firstLocator?.sourceVersionId ?? null,
      sourceVersionNumber: firstLocator?.sourceVersionNumber ?? null,
      format: firstLocator?.format ?? fallbackFormat,
      checksum: targetVersion.checksum,
      fragments,
    };
  }

  private async persistOrDeduplicateNormalization(params: {
    material: LoadedMaterialRecord;
    rawNorm: RawContentNormalizationResult;
    sourceVersionId: string | null;
    sourceVersionNumber: number | null;
    documentId: string | null;
    explicitIdempotencyKey: string | null;
    forceNewVersion: boolean;
    correlationId?: string;
  }): Promise<MaterialNormalizationResult> {
    const {
      material,
      rawNorm,
      sourceVersionId,
      sourceVersionNumber,
      documentId,
      explicitIdempotencyKey,
      forceNewVersion,
      correlationId,
    } = params;

    const autoIdempotencyKey = buildAutoNormalizationKey(
      material.id,
      rawNorm.normalizationChecksum,
    );
    const effectiveIdempotencyKey =
      explicitIdempotencyKey ?? (forceNewVersion ? null : autoIdempotencyKey);

    // 1. Check explicit idempotency key first (deduplicate or reject conflict).
    if (explicitIdempotencyKey !== null) {
      const existingByKey = await this.prisma.processingOperation.findUnique({
        where: { idempotencyKey: explicitIdempotencyKey },
      });

      if (existingByKey) {
        const existingVersion =
          existingByKey.versionId !== null
            ? material.versions.find((v) => v.id === existingByKey.versionId)
            : undefined;

        const samePayload =
          existingByKey.materialId === material.id &&
          existingByKey.operationType === 'NORMALIZE' &&
          existingVersion !== undefined &&
          existingVersion.checksum === rawNorm.normalizationChecksum;

        if (!samePayload) {
          throw new ConflictException({
            code: 'NORMALIZATION_IDEMPOTENCY_CONFLICT',
            message:
              'Idempotency key was already used for a different normalization payload',
          });
        }

        return this.buildResultFromExistingNormalizedVersion({
          material,
          version: existingVersion,
          existingOperation: existingByKey,
          deduplicated: true,
          fallbackFormat: rawNorm.format,
          fallbackSourceVersionId: sourceVersionId,
          fallbackSourceVersionNumber: sourceVersionNumber,
          fallbackWarnings: rawNorm.warnings,
          fallbackDocumentLanguage: rawNorm.documentLanguage,
          fallbackSourceBlockCount: rawNorm.sourceBlockCount,
        });
      }
    }

    // 2. Check existing normalized version by deterministic checksum to avoid
    // duplicate normalization of identical extracted content.
    if (!forceNewVersion) {
      const expectedVersionStatus: MaterialVersionStatus =
        rawNorm.status === 'normalized' ? 'READY' : 'FAILED';

      const existingNormalized = material.versions.find(
        (version) =>
          version.checksum === rawNorm.normalizationChecksum &&
          version.status === expectedVersionStatus &&
          isVersionMarkedNormalized(version),
      );

      if (existingNormalized) {
        return this.buildResultFromExistingNormalizedVersion({
          material,
          version: existingNormalized,
          deduplicated: true,
          fallbackFormat: rawNorm.format,
          fallbackSourceVersionId: sourceVersionId,
          fallbackSourceVersionNumber: sourceVersionNumber,
          fallbackWarnings: rawNorm.warnings,
          fallbackDocumentLanguage: rawNorm.documentLanguage,
          fallbackSourceBlockCount: rawNorm.sourceBlockCount,
        });
      }

      if (effectiveIdempotencyKey !== null) {
        const existingAutoOp = await this.prisma.processingOperation.findUnique(
          {
            where: { idempotencyKey: effectiveIdempotencyKey },
          },
        );
        if (
          existingAutoOp &&
          existingAutoOp.materialId === material.id &&
          existingAutoOp.versionId !== null
        ) {
          const existingVersion = await this.prisma.materialVersion.findUnique({
            where: { id: existingAutoOp.versionId },
            include: {
              operations: {
                orderBy: { createdAt: 'desc' },
              },
            },
          });
          if (existingVersion) {
            return this.buildResultFromExistingNormalizedVersion({
              material,
              version: existingVersion,
              existingOperation: existingAutoOp,
              deduplicated: true,
              fallbackFormat: rawNorm.format,
              fallbackSourceVersionId: sourceVersionId,
              fallbackSourceVersionNumber: sourceVersionNumber,
              fallbackWarnings: rawNorm.warnings,
              fallbackDocumentLanguage: rawNorm.documentLanguage,
              fallbackSourceBlockCount: rawNorm.sourceBlockCount,
            });
          }
        }
      }
    }

    // 3. Create a brand new MaterialVersion (never overwriting previous ones)
    // and linked NORMALIZE ProcessingOperation.
    const nextVersionNumber = (material.versions[0]?.versionNumber ?? 0) + 1;
    const retentionUntil = calculateOperationRetentionUntil();

    const newVersion = await this.prisma.materialVersion.create({
      data: {
        materialId: material.id,
        versionNumber: nextVersionNumber,
        status: 'PROCESSING',
        checksum: rawNorm.normalizationChecksum,
      },
    });

    let operation: {
      id: string;
      status: OperationStatus;
    };

    try {
      operation = await this.prisma.processingOperation.create({
        data: {
          materialId: material.id,
          versionId: newVersion.id,
          operationType: 'NORMALIZE',
          status: 'PROCESSING',
          idempotencyKey: effectiveIdempotencyKey,
          startedAt: new Date(),
          retentionUntil,
        },
      });
    } catch (createOpError) {
      if (
        isUniqueConstraintError(createOpError) &&
        effectiveIdempotencyKey !== null
      ) {
        // Concurrent normalization won the unique idempotency key race; clean up
        // the empty PROCESSING version and return the winning result.
        await this.safeDeleteEmptyVersion(newVersion.id);
        const winningOp = await this.prisma.processingOperation.findUnique({
          where: { idempotencyKey: effectiveIdempotencyKey },
        });
        if (winningOp && winningOp.versionId) {
          const winningVersion = await this.prisma.materialVersion.findUnique({
            where: { id: winningOp.versionId },
            include: { operations: { orderBy: { createdAt: 'desc' } } },
          });
          if (
            winningVersion &&
            winningOp.materialId === material.id &&
            winningVersion.checksum === rawNorm.normalizationChecksum
          ) {
            return this.buildResultFromExistingNormalizedVersion({
              material,
              version: winningVersion,
              existingOperation: winningOp,
              deduplicated: true,
              fallbackFormat: rawNorm.format,
              fallbackSourceVersionId: sourceVersionId,
              fallbackSourceVersionNumber: sourceVersionNumber,
              fallbackWarnings: rawNorm.warnings,
              fallbackDocumentLanguage: rawNorm.documentLanguage,
              fallbackSourceBlockCount: rawNorm.sourceBlockCount,
            });
          }
        }
        throw new ConflictException({
          code: 'NORMALIZATION_IDEMPOTENCY_CONFLICT',
          message:
            'Idempotency key was already used for a different normalization payload',
        });
      }

      await this.safeDeleteEmptyVersion(newVersion.id);
      throw createOpError;
    }

    // 4. Traceable insufficient content or upstream failure: persist FAILED
    // version (0 blocks) and FAILED NORMALIZE operation.
    if (rawNorm.status !== 'normalized') {
      const errorCode: ContentNormalizationErrorCode =
        rawNorm.error?.code ??
        (rawNorm.status === 'insufficient_content'
          ? 'NORMALIZATION_INSUFFICIENT_CONTENT'
          : 'NORMALIZATION_FAILED');
      const errorMessage = sanitizeErrorMessage(
        rawNorm.error?.message ?? 'Content normalization could not be completed',
      );

      await this.markNormalizationFailed(
        newVersion.id,
        operation.id,
        errorCode,
        errorMessage,
        false,
      );

      return {
        status: rawNorm.status,
        deduplicated: false,
        format: rawNorm.format,
        materialId: material.id,
        subjectId: material.subjectId,
        periodId: material.periodId,
        versionId: newVersion.id,
        versionNumber: newVersion.versionNumber,
        versionStatus: 'FAILED',
        sourceVersionId,
        sourceVersionNumber,
        operationId: operation.id,
        operationStatus: 'FAILED',
        documentId,
        checksum: rawNorm.normalizationChecksum,
        documentLanguage: rawNorm.documentLanguage,
        fragments: [],
        normalizedCharCount: rawNorm.normalizedCharCount,
        sourceBlockCount: rawNorm.sourceBlockCount,
        fragmentCount: 0,
        requiresReview: rawNorm.requiresReview,
        warnings: rawNorm.warnings,
        error: {
          code: errorCode,
          message: errorMessage,
        },
      };
    }

    // 5. Persist normalized fragments linked to materialId, newVersion.id,
    // versionNumber, and sourceVersionId/sourceVersionNumber.
    try {
      const enrichedFragments = rawNorm.fragments.map((fragment) => {
        const enrichedLocator: NormalizedSourceLocator = {
          ...fragment.sourceLocator,
          materialId: material.id,
          versionId: newVersion.id,
          versionNumber: newVersion.versionNumber,
          sourceVersionId,
          sourceVersionNumber,
          subjectId: material.subjectId,
          periodId: material.periodId,
          documentId: fragment.sourceLocator.documentId ?? documentId,
        };
        return {
          ...fragment,
          sourceLocator: enrichedLocator,
        };
      });

      const updatedVersion = await this.prisma.materialVersion.update({
        where: { id: newVersion.id },
        data: {
          status: 'READY',
          blocks: {
            create: enrichedFragments.map((fragment) => ({
              ordinal: fragment.ordinal,
              blockType: fragment.blockType,
              text: fragment.text,
              sourceLocator: toInputJson(fragment.sourceLocator),
            })),
          },
        },
        include: {
          blocks: {
            orderBy: { ordinal: 'asc' },
          },
        },
      });

      const completedAt = this.clock.now();
      await this.prisma.processingOperation.update({
        where: { id: operation.id },
        data: {
          status: 'SUCCEEDED',
          completedAt,
          errorCode: null,
          errorMessage: null,
        },
      });

      await safePublishSyncnotesEvent(
        () =>
          this.eventPublisher.publishMaterialIndexed({
            materialId: material.id,
            resourceVersion: updatedVersion.versionNumber,
            ownerId: material.ownerId,
            operationId: operation.id,
            correlationId: resolveSyncnotesCorrelationId(
              correlationId,
              `corr-${operation.id}`,
            ),
            occurredAt: completedAt,
          }),
        this.logger,
        `content normalization completion for material ${material.id} v${updatedVersion.versionNumber}`,
      );

      const persistedFragments: PersistedNormalizedFragment[] =
        updatedVersion.blocks.map((persisted, index) => {
          const enriched = enrichedFragments[index]!;
          return {
            id: persisted.id,
            materialId: material.id,
            versionId: persisted.versionId,
            versionNumber: updatedVersion.versionNumber,
            sourceVersionId,
            sourceVersionNumber,
            ordinal: persisted.ordinal,
            blockType: persisted.blockType,
            kind: enriched.kind,
            text: persisted.text,
            language: enriched.language,
            level: enriched.level,
            locator: enriched.locator,
            sourceLocator: enriched.sourceLocator,
          };
        });

      return {
        status: 'normalized',
        deduplicated: false,
        format: rawNorm.format,
        materialId: material.id,
        subjectId: material.subjectId,
        periodId: material.periodId,
        versionId: updatedVersion.id,
        versionNumber: updatedVersion.versionNumber,
        versionStatus: 'READY',
        sourceVersionId,
        sourceVersionNumber,
        operationId: operation.id,
        operationStatus: 'SUCCEEDED',
        documentId,
        checksum: rawNorm.normalizationChecksum,
        documentLanguage: rawNorm.documentLanguage,
        fragments: persistedFragments,
        normalizedCharCount: rawNorm.normalizedCharCount,
        sourceBlockCount: rawNorm.sourceBlockCount,
        fragmentCount: persistedFragments.length,
        requiresReview: rawNorm.requiresReview,
        warnings: rawNorm.warnings,
        error: null,
      };
    } catch (persistError) {
      const errorMessage = sanitizeErrorMessage(
        persistError instanceof Error && persistError.message.trim().length > 0
          ? persistError.message
          : 'Unexpected error while persisting normalized fragments',
      );
      await this.markNormalizationFailed(
        newVersion.id,
        operation.id,
        'NORMALIZATION_FAILED',
        errorMessage,
        explicitIdempotencyKey === null,
      );

      return {
        status: 'failed',
        deduplicated: false,
        format: rawNorm.format,
        materialId: material.id,
        subjectId: material.subjectId,
        periodId: material.periodId,
        versionId: newVersion.id,
        versionNumber: newVersion.versionNumber,
        versionStatus: 'FAILED',
        sourceVersionId,
        sourceVersionNumber,
        operationId: operation.id,
        operationStatus: 'FAILED',
        documentId,
        checksum: rawNorm.normalizationChecksum,
        documentLanguage: rawNorm.documentLanguage,
        fragments: [],
        normalizedCharCount: 0,
        sourceBlockCount: rawNorm.sourceBlockCount,
        fragmentCount: 0,
        requiresReview: false,
        warnings: rawNorm.warnings,
        error: {
          code: 'NORMALIZATION_FAILED',
          message: errorMessage,
        },
      };
    }
  }

  private async loadValidatedMaterial(
    materialIdRaw: string,
    ownerId: string | undefined,
    requireActive: boolean,
  ): Promise<LoadedMaterialRecord> {
    const materialId = materialIdRaw?.trim();
    if (!materialId || !isUuid(materialId)) {
      throw new NotFoundException({
        code: 'MATERIAL_NOT_FOUND',
        message: 'Study material was not found',
      });
    }

    const material = (await this.prisma.studyMaterial.findUnique({
      where: { id: materialId },
      include: {
        owner: {
          select: {
            id: true,
            externalId: true,
          },
        },
        sources: {
          orderBy: { createdAt: 'asc' },
          take: 1,
        },
        versions: {
          orderBy: { versionNumber: 'desc' },
          include: {
            operations: {
              orderBy: { createdAt: 'desc' },
            },
          },
        },
      },
    })) as LoadedMaterialRecord | null;

    if (!material) {
      throw new NotFoundException({
        code: 'MATERIAL_NOT_FOUND',
        message: 'Study material was not found',
      });
    }

    if (ownerId !== undefined) {
      const normalizedOwner = ownerId.trim();
      const matchesOwner =
        normalizedOwner.length > 0 &&
        (material.owner.id === normalizedOwner ||
          material.owner.externalId === normalizedOwner);

      if (!matchesOwner) {
        throw new ForbiddenException({
          code: 'MATERIAL_NOT_AUTHORIZED',
          message: 'The material does not belong to the requesting user',
        });
      }
    }

    if (requireActive && material.status !== 'ACTIVE') {
      throw new UnprocessableEntityException({
        code: 'MATERIAL_NOT_ACTIVE',
        message: 'Material is not active for content normalization',
      });
    }

    return material;
  }

  private async resolveSourceVersion(
    material: LoadedMaterialRecord,
    input: NormalizeMaterialVersionInput,
  ): Promise<{ version: LoadedVersionSummary; alreadyNormalized: boolean }> {
    if (input.sourceVersionId !== undefined) {
      const trimmedId = input.sourceVersionId.trim();
      if (!isUuid(trimmedId)) {
        throw new NotFoundException({
          code: 'SOURCE_VERSION_NOT_FOUND',
          message: 'Source extraction version was not found',
        });
      }
      const matched = material.versions.find(
        (version) => version.id === trimmedId,
      );
      if (!matched) {
        throw new NotFoundException({
          code: 'SOURCE_VERSION_NOT_FOUND',
          message: 'Source extraction version was not found',
        });
      }
      const alreadyNormalized = await this.isVersionNormalized(matched);
      return { version: matched, alreadyNormalized };
    }

    if (input.sourceVersionNumber !== undefined) {
      if (
        !Number.isInteger(input.sourceVersionNumber) ||
        input.sourceVersionNumber <= 0
      ) {
        throw new NotFoundException({
          code: 'SOURCE_VERSION_NOT_FOUND',
          message: 'Source extraction version was not found',
        });
      }
      const matched = material.versions.find(
        (version) => version.versionNumber === input.sourceVersionNumber,
      );
      if (!matched) {
        throw new NotFoundException({
          code: 'SOURCE_VERSION_NOT_FOUND',
          message: 'Source extraction version was not found',
        });
      }
      const alreadyNormalized = await this.isVersionNormalized(matched);
      return { version: matched, alreadyNormalized };
    }

    // Default: pick the latest non-normalized extraction version.
    for (const version of material.versions) {
      if (!(await this.isVersionNormalized(version))) {
        return { version, alreadyNormalized: false };
      }
    }

    // If only normalized versions exist and caller did not request forceNewVersion,
    // return the latest normalized version as deduplicated.
    if (!input.forceNewVersion && material.versions.length > 0) {
      return { version: material.versions[0]!, alreadyNormalized: true };
    }

    throw new UnprocessableEntityException({
      code: 'SOURCE_VERSION_NOT_FOUND',
      message: 'No extracted material version is available for normalization',
    });
  }

  private async isVersionNormalized(
    version: LoadedVersionSummary,
  ): Promise<boolean> {
    if (isVersionMarkedNormalized(version)) {
      return true;
    }
    if (version.status !== 'READY') {
      return false;
    }
    const sampleBlocks = await this.prisma.contentBlock.findMany({
      where: { versionId: version.id },
      orderBy: { ordinal: 'asc' },
      take: 1,
    });
    const first = sampleBlocks[0];
    if (!first) {
      return false;
    }
    const locator = asRecord(first.sourceLocator);
    return locator.normalized === true;
  }

  private async buildResultFromExistingNormalizedVersion(params: {
    material: LoadedMaterialRecord;
    version: LoadedVersionSummary;
    existingOperation?: {
      id: string;
      status: OperationStatus;
      errorCode: string | null;
      errorMessage: string | null;
    };
    deduplicated: boolean;
    fallbackFormat: NormalizedSourceFormat | null;
    fallbackSourceVersionId?: string | null;
    fallbackSourceVersionNumber?: number | null;
    fallbackWarnings?: RawContentNormalizationResult['warnings'];
    fallbackDocumentLanguage?: string | null;
    fallbackSourceBlockCount?: number;
  }): Promise<MaterialNormalizationResult> {
    const { material, version } = params;
    const blocks = await this.prisma.contentBlock.findMany({
      where: { versionId: version.id },
      orderBy: { ordinal: 'asc' },
    });

    const format =
      resolveVersionFormat(blocks, material.sources[0]) ??
      params.fallbackFormat ??
      'pdf';
    const fragments = blocks.map((block) =>
      hydratePersistedFragment(block, material, version.versionNumber, format),
    );

    const normalizeOp =
      params.existingOperation ??
      findLatestOperationByType(version.operations, 'NORMALIZE');

    const errorCode =
      (normalizeOp?.errorCode as ContentNormalizationErrorCode | null) ?? null;
    const errorMessage = normalizeOp?.errorMessage ?? null;

    let status: ContentNormalizationStatus;
    let requiresReview = false;
    if (version.status === 'READY') {
      status = 'normalized';
    } else if (
      errorCode !== null &&
      INSUFFICIENT_CONTENT_ERROR_CODES.has(errorCode)
    ) {
      status = 'insufficient_content';
      requiresReview = true;
    } else {
      status = 'failed';
    }

    const firstLocator = fragments[0]?.sourceLocator;
    const sourceVersionId =
      firstLocator?.sourceVersionId ?? params.fallbackSourceVersionId ?? null;
    const sourceVersionNumber =
      firstLocator?.sourceVersionNumber ??
      params.fallbackSourceVersionNumber ??
      null;
    const documentId =
      firstLocator?.documentId ?? material.sources[0]?.reference?.trim() ?? null;
    const documentLanguage =
      params.fallbackDocumentLanguage ??
      fragments.find(
        (fragment) =>
          (fragment.kind === 'paragraph' || fragment.kind === 'heading') &&
          fragment.language !== null,
      )?.language ??
      null;
    const normalizedCharCount = countMeaningfulChars(
      fragments.map((fragment) => fragment.text).join(' '),
    );

    const distinctSourceBlocks = new Set(
      fragments.map((fragment) => fragment.sourceLocator.sourceBlockOrdinal),
    ).size;

    return {
      status,
      deduplicated: params.deduplicated,
      format,
      materialId: material.id,
      subjectId: material.subjectId,
      periodId: material.periodId,
      versionId: version.id,
      versionNumber: version.versionNumber,
      versionStatus: version.status,
      sourceVersionId,
      sourceVersionNumber,
      operationId: normalizeOp?.id ?? version.id,
      operationStatus:
        normalizeOp?.status ??
        (version.status === 'READY' ? 'SUCCEEDED' : 'FAILED'),
      documentId,
      checksum: version.checksum ?? '',
      documentLanguage,
      fragments,
      normalizedCharCount,
      sourceBlockCount:
        params.fallbackSourceBlockCount ?? distinctSourceBlocks,
      fragmentCount: fragments.length,
      requiresReview,
      warnings: params.fallbackWarnings ?? [],
      error:
        status === 'normalized'
          ? null
          : {
              code: errorCode ?? 'NORMALIZATION_FAILED',
              message:
                errorMessage ?? 'Content normalization could not be completed',
            },
    };
  }

  private async markNormalizationFailed(
    versionId: string,
    operationId: string,
    errorCode: ContentNormalizationErrorCode,
    errorMessage: string,
    clearIdempotencyKey: boolean,
  ): Promise<void> {
    try {
      await this.prisma.materialVersion.update({
        where: { id: versionId },
        data: { status: 'FAILED' },
      });
      await this.prisma.processingOperation.update({
        where: { id: operationId },
        data: {
          status: 'FAILED',
          completedAt: new Date(),
          errorCode,
          errorMessage,
          ...(clearIdempotencyKey ? { idempotencyKey: null } : {}),
        },
      });
    } catch (persistError) {
      this.logger.error(
        `Failed to persist FAILED normalization state for operation ${operationId}: ${
          persistError instanceof Error ? persistError.message : 'unknown error'
        }`,
      );
    }
  }

  private async safeDeleteEmptyVersion(versionId: string): Promise<void> {
    try {
      await this.prisma.materialVersion.delete({
        where: { id: versionId },
      });
    } catch {
      // Best-effort cleanup after concurrent race
    }
  }
}

function hydratePersistedFragment(
  block: LoadedBlockRow,
  material: LoadedMaterialRecord,
  versionNumber: number,
  fallbackFormat: NormalizedSourceFormat,
): PersistedNormalizedFragment {
  const raw = asRecord(block.sourceLocator);
  const format: NormalizedSourceFormat =
    raw.format === 'xlsx' || raw.format === 'pdf' ? raw.format : fallbackFormat;

  const kind = resolveKindFromPersisted(raw.kind, block.blockType);
  const language =
    typeof raw.language === 'string' && raw.language.trim().length > 0
      ? raw.language.trim()
      : null;
  const level =
    kind === 'heading' &&
    typeof raw.level === 'number' &&
    Number.isInteger(raw.level) &&
    raw.level >= 1 &&
    raw.level <= 6
      ? raw.level
      : null;

  const sourceVersionId =
    typeof raw.sourceVersionId === 'string' ? raw.sourceVersionId : null;
  const sourceVersionNumber =
    typeof raw.sourceVersionNumber === 'number' &&
    Number.isInteger(raw.sourceVersionNumber)
      ? raw.sourceVersionNumber
      : null;
  const sourceBlockOrdinal =
    typeof raw.sourceBlockOrdinal === 'number' &&
    Number.isInteger(raw.sourceBlockOrdinal)
      ? raw.sourceBlockOrdinal
      : block.ordinal;
  const sourceBlockId =
    typeof raw.sourceBlockId === 'string' ? raw.sourceBlockId : null;
  const fragmentIndex =
    typeof raw.fragmentIndex === 'number' && Number.isInteger(raw.fragmentIndex)
      ? raw.fragmentIndex
      : 1;
  const fragmentCount =
    typeof raw.fragmentCount === 'number' && Number.isInteger(raw.fragmentCount)
      ? raw.fragmentCount
      : 1;
  const documentId =
    typeof raw.documentId === 'string'
      ? raw.documentId
      : (material.sources[0]?.reference?.trim() ?? null);

  let sourceLocator: NormalizedSourceLocator;

  if (format === 'pdf') {
    const page =
      typeof raw.page === 'number' && Number.isInteger(raw.page) ? raw.page : 1;
    const pageCount =
      typeof raw.pageCount === 'number' && Number.isInteger(raw.pageCount)
        ? raw.pageCount
        : null;
    const blockIndexOnPage =
      typeof raw.blockIndexOnPage === 'number' &&
      Number.isInteger(raw.blockIndexOnPage)
        ? raw.blockIndexOnPage
        : block.ordinal + 1;
    const localizer =
      typeof raw.localizer === 'string' && raw.localizer.trim().length > 0
        ? raw.localizer.trim()
        : `page:${page}#block:${blockIndexOnPage}`;
    const locator =
      typeof raw.locator === 'string' && raw.locator.trim().length > 0
        ? raw.locator.trim()
        : `page ${page}, block ${blockIndexOnPage}`;

    const pdfLocator: NormalizedPdfSourceLocator = {
      normalized: true,
      schemaVersion: NORMALIZATION_SCHEMA_VERSION,
      format: 'pdf',
      page,
      pageCount,
      blockIndexOnPage,
      heading: typeof raw.heading === 'string' ? raw.heading : null,
      kind,
      language,
      level,
      localizer,
      locator,
      sourceBlockOrdinal,
      ...(sourceBlockId ? { sourceBlockId } : {}),
      fragmentIndex,
      fragmentCount,
      documentId,
      materialId: material.id,
      versionId: block.versionId,
      versionNumber,
      sourceVersionId,
      sourceVersionNumber,
      subjectId: material.subjectId,
      periodId: material.periodId,
    };
    sourceLocator = pdfLocator;
  } else {
    const sheetName =
      typeof raw.sheetName === 'string' && raw.sheetName.trim().length > 0
        ? raw.sheetName.trim()
        : 'Sheet1';
    const cell = typeof raw.cell === 'string' ? raw.cell : null;
    const range = typeof raw.range === 'string' ? raw.range : cell;
    const sheetRange =
      typeof raw.sheetRange === 'string' ? raw.sheetRange : null;
    const localizer =
      typeof raw.localizer === 'string' && raw.localizer.trim().length > 0
        ? raw.localizer.trim()
        : sheetRange
          ? `sheet:${sheetRange}`
          : `sheet:${sheetName}`;
    const locator =
      typeof raw.locator === 'string' && raw.locator.trim().length > 0
        ? raw.locator.trim()
        : `sheet "${sheetName}"`;

    const xlsxLocator: NormalizedXlsxSourceLocator = {
      normalized: true,
      schemaVersion: NORMALIZATION_SCHEMA_VERSION,
      format: 'xlsx',
      sheetName,
      sheetIndex: typeof raw.sheetIndex === 'number' ? raw.sheetIndex : null,
      sheetCount: typeof raw.sheetCount === 'number' ? raw.sheetCount : null,
      row: typeof raw.row === 'number' ? raw.row : null,
      rowStart: typeof raw.rowStart === 'number' ? raw.rowStart : null,
      rowEnd: typeof raw.rowEnd === 'number' ? raw.rowEnd : null,
      columnStart: typeof raw.columnStart === 'string' ? raw.columnStart : null,
      columnEnd: typeof raw.columnEnd === 'string' ? raw.columnEnd : null,
      cell,
      cells: Array.isArray(raw.cells)
        ? raw.cells.filter((entry): entry is string => typeof entry === 'string')
        : [],
      range,
      sheetRange,
      kind,
      language,
      level,
      localizer,
      locator,
      sourceBlockOrdinal,
      ...(sourceBlockId ? { sourceBlockId } : {}),
      fragmentIndex,
      fragmentCount,
      ...(raw.formulaPolicy === 'stored_value_no_recalculation'
        ? { formulaPolicy: raw.formulaPolicy as XlsxFormulaPolicy }
        : {}),
      ...(typeof raw.hasCachedValue === 'boolean'
        ? { hasCachedValue: raw.hasCachedValue }
        : {}),
      ...(raw.recalculated === false ? { recalculated: false as const } : {}),
      ...(typeof raw.flaggedFormula === 'boolean'
        ? { flaggedFormula: raw.flaggedFormula }
        : {}),
      documentId,
      materialId: material.id,
      versionId: block.versionId,
      versionNumber,
      sourceVersionId,
      sourceVersionNumber,
      subjectId: material.subjectId,
      periodId: material.periodId,
    };
    sourceLocator = xlsxLocator;
  }

  return {
    id: block.id,
    materialId: material.id,
    versionId: block.versionId,
    versionNumber,
    sourceVersionId,
    sourceVersionNumber,
    ordinal: block.ordinal,
    blockType: block.blockType,
    kind,
    text: block.text,
    language,
    level,
    locator: sourceLocator.localizer,
    sourceLocator,
  };
}

function resolveKindFromPersisted(
  rawKind: unknown,
  blockType: ContentBlockType,
): NormalizedBlockKind {
  if (
    rawKind === 'heading' ||
    rawKind === 'paragraph' ||
    rawKind === 'code' ||
    rawKind === 'math' ||
    rawKind === 'table'
  ) {
    return rawKind;
  }
  switch (blockType) {
    case 'CODE':
      return 'code';
    case 'FORMULA':
      return 'math';
    case 'TABLE':
      return 'table';
    default:
      return 'paragraph';
  }
}

function isVersionMarkedNormalized(version: LoadedVersionSummary): boolean {
  return version.operations.some((op) => op.operationType === 'NORMALIZE');
}

function findLatestOperationByType(
  operations: LoadedOperationSummary[],
  type: 'INGEST' | 'EXTRACT' | 'NORMALIZE',
): LoadedOperationSummary | undefined {
  return operations.find((op) => op.operationType === type);
}

function resolveVersionFormat(
  blocks: LoadedBlockRow[],
  source: LoadedMaterialRecord['sources'][number] | undefined,
): NormalizedSourceFormat | null {
  for (const block of blocks) {
    const locator = asRecord(block.sourceLocator);
    if (locator.format === 'pdf' || locator.format === 'xlsx') {
      return locator.format;
    }
    if (typeof locator.sheetName === 'string') {
      return 'xlsx';
    }
    if (typeof locator.page === 'number') {
      return 'pdf';
    }
  }
  return resolveMaterialSourceFormat(source);
}

function resolveMaterialSourceFormat(
  source: LoadedMaterialRecord['sources'][number] | undefined,
): NormalizedSourceFormat | null {
  if (!source) {
    return null;
  }
  const metadata = asRecord(source.metadata);
  if (typeof metadata.format === 'string') {
    const lowered = metadata.format.trim().toLowerCase();
    if (lowered === 'pdf' || lowered === 'xlsx') {
      return lowered;
    }
  }
  if (typeof source.label === 'string') {
    const lowered = source.label.trim().toLowerCase();
    if (lowered === 'pdf' || lowered === 'xlsx') {
      return lowered;
    }
  }
  return null;
}

function extractDeclaredLanguage(metadata: Prisma.JsonValue | null): string | null {
  const meta = asRecord(metadata);
  const declared = asRecord(meta.declaredMetadata);
  const rawLang =
    typeof declared.language === 'string'
      ? declared.language
      : typeof meta.language === 'string'
        ? meta.language
        : null;
  if (!rawLang || rawLang.trim().length === 0) {
    return null;
  }
  return rawLang.trim().toLowerCase();
}

function validateOptionalIdempotencyKey(raw?: string): string | null {
  if (raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 128) {
    throw new UnprocessableEntityException({
      code: 'INVALID_IDEMPOTENCY_KEY',
      message: 'Idempotency key must be a non-empty string up to 128 characters',
    });
  }
  return trimmed;
}

function buildAutoNormalizationKey(
  materialId: string,
  normalizationChecksum: string,
): string {
  return `normalize:${materialId}:${normalizationChecksum}`;
}

function isNormalizeBlocksInput(
  input: SupportedExtractionResult | NormalizeBlocksInput,
): input is NormalizeBlocksInput {
  return 'format' in input && (input.format === 'pdf' || input.format === 'xlsx');
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function sanitizeErrorMessage(message: string): string {
  const normalized = message.trim();
  if (normalized.length === 0) {
    return 'Content normalization failed';
  }
  return normalized.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function toInputJson(value: NormalizedSourceLocator): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
