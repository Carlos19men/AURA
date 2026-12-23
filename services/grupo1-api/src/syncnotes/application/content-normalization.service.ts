import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  MaterialStatus,
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
} from '@prisma/client';
import {
  SyncnotesCorrelationPrefix,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesFormat,
  SyncnotesPipelineStatus,
  SyncnotesSortOrder,
  UNKNOWN_ERROR_MESSAGE,
} from '../syncnotes.constants.js';
import { PrismaService } from '../infrastructure/prisma.service.js';
import { MaterialAccessService } from './material-access.service.js';
import { calculateOperationRetentionUntil } from '../infrastructure/import-worker.service.js';
import {
  normalizeExtractedBlocks,
  normalizeExtractionOutput,
} from '../domain/content-normalizer.js';
import { INSUFFICIENT_CONTENT_ERROR_CODES } from '../domain/content-normalization.types.js';
import type {
  ContentNormalizationErrorCode,
  GetNormalizedFragmentsInput,
  MaterialNormalizationResult,
  NormalizationOptions,
  NormalizeBlocksInput,
  NormalizedFragmentsView,
  NormalizedSourceFormat,
  NormalizeExtractionResultInput,
  NormalizeMaterialVersionInput,
  RawContentNormalizationResult,
  SupportedExtractionResult,
} from '../domain/content-normalization.types.js';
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
import {
  assertMaterialOwnership,
  assertValidMaterialId,
  isUuid,
  toInputJson,
} from './extraction/extraction-common.helpers.js';
import type {
  LoadedMaterialRecord,
  LoadedVersionSummary,
} from './normalization/normalization-types.js';
import {
  asRecord,
  assertMaterialMatchesExtraction,
  buildAutoNormalizationKey,
  buildNormalizationOptions,
  findLatestOperationByType,
  isNormalizeBlocksInput,
  isUniqueConstraintError,
  isVersionMarkedNormalized,
  resolveExtractionSourceVersion,
  resolveMaterialSourceFormat,
  resolveTargetNormalizedVersion,
  resolveVersionFormat,
  sanitizeNormalizationErrorMessage,
  validateOptionalIdempotencyKey,
} from './normalization/normalization-validation.helpers.js';
import {
  buildExistingNormalizationResult,
  buildFailedNormalizationResult,
  enrichNormalizedFragments,
  hydratePersistedFragment,
  mapPersistedNormalizedFragments,
} from './normalization/normalization-mapping.helpers.js';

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
    if (resolvedSource.alreadyNormalized) {
      return this.buildResultFromExistingNormalizedVersion({
        material,
        version: resolvedSource.version,
        deduplicated: true,
        fallbackFormat: resolveMaterialSourceFormat(material.sources[0]),
      });
    }

    const sourceVersion = resolvedSource.version;
    if (sourceVersion.status === MaterialVersionStatus.PROCESSING) {
      throw new ConflictException({
        code: SyncnotesErrorCode.SOURCE_VERSION_PROCESSING,
        message: SyncnotesErrorMessage.SOURCE_VERSION_PROCESSING,
      });
    }

    const sourceBlocks = await this.prisma.contentBlock.findMany({
      where: { versionId: sourceVersion.id },
      orderBy: { ordinal: SyncnotesSortOrder.ASC },
    });

    const format = resolveVersionFormat(sourceBlocks, material.sources[0]);
    if (!format) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.NORMALIZATION_UNSUPPORTED_SOURCE,
        message: SyncnotesErrorMessage.NORMALIZATION_UNSUPPORTED_SOURCE,
      });
    }

    const documentId =
      input.options?.documentId !== undefined
        ? input.options.documentId
        : (material.sources[0]?.reference?.trim() ?? null);
    const normalizationOptions = buildNormalizationOptions(
      material,
      input.options,
      documentId,
    );

    let rawNorm: RawContentNormalizationResult;
    if (sourceVersion.status === MaterialVersionStatus.FAILED) {
      const extractOp = findLatestOperationByType(
        sourceVersion.operations,
        OperationType.EXTRACT,
      );
      const upstreamCode =
        (extractOp?.errorCode as ContentNormalizationErrorCode | null) ??
        SyncnotesErrorCode.NORMALIZATION_SOURCE_FAILED;
      const upstreamMessage =
        extractOp?.errorMessage ??
        SyncnotesErrorMessage.NORMALIZATION_SOURCE_FAILED;
      const isInsufficient = INSUFFICIENT_CONTENT_ERROR_CODES.has(upstreamCode);

      rawNorm = normalizeExtractedBlocks({
        format,
        blocks: [],
        options: normalizationOptions,
        upstreamStatus: isInsufficient
          ? SyncnotesPipelineStatus.INSUFFICIENT_CONTENT
          : SyncnotesPipelineStatus.FAILED,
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
        upstreamStatus: SyncnotesPipelineStatus.EXTRACTED,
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
    assertMaterialMatchesExtraction(extraction, material.id);

    const { sourceVersionId, sourceVersionNumber } =
      resolveExtractionSourceVersion(material, input);

    const documentId =
      input.options?.documentId !== undefined
        ? input.options.documentId
        : 'documentId' in extraction && typeof extraction.documentId === 'string'
          ? extraction.documentId
          : (material.sources[0]?.reference?.trim() ?? null);
    const normalizationOptions = buildNormalizationOptions(
      material,
      input.options,
      documentId,
    );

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

    const material = await this.findMaterialAggregate(authorized.material.id);
    if (!material) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
        message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
      });
    }

    const targetVersion = resolveTargetNormalizedVersion(material, input);
    const blocks = await this.prisma.contentBlock.findMany({
      where: { versionId: targetVersion.id },
      orderBy: { ordinal: SyncnotesSortOrder.ASC },
    });

    const fallbackFormat = resolveVersionFormat(blocks, material.sources[0]);
    const fragments = blocks.map((block) =>
      hydratePersistedFragment(
        block,
        material,
        targetVersion.versionNumber,
        fallbackFormat ?? SyncnotesFormat.PDF,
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

    if (explicitIdempotencyKey !== null) {
      const existing = await this.tryDeduplicateByExplicitKey(
        material,
        rawNorm,
        explicitIdempotencyKey,
        sourceVersionId,
        sourceVersionNumber,
      );
      if (existing) {
        return existing;
      }
    }

    if (!forceNewVersion) {
      const existing = await this.tryDeduplicateByChecksumOrKey(
        material,
        rawNorm,
        effectiveIdempotencyKey,
        sourceVersionId,
        sourceVersionNumber,
      );
      if (existing) {
        return existing;
      }
    }

    const nextVersionNumber = (material.versions[0]?.versionNumber ?? 0) + 1;
    const newVersion = await this.prisma.materialVersion.create({
      data: {
        materialId: material.id,
        versionNumber: nextVersionNumber,
        status: MaterialVersionStatus.PROCESSING,
        checksum: rawNorm.normalizationChecksum,
      },
    });

    const createdOpOrResult = await this.createNormalizeOperationOrDeduplicate({
      material,
      newVersionId: newVersion.id,
      effectiveIdempotencyKey,
      rawNorm,
      sourceVersionId,
      sourceVersionNumber,
    });
    if ('deduplicated' in createdOpOrResult) {
      return createdOpOrResult;
    }
    const operation = createdOpOrResult;

    if (rawNorm.status !== SyncnotesPipelineStatus.NORMALIZED) {
      const errorCode: ContentNormalizationErrorCode =
        rawNorm.error?.code ??
        (rawNorm.status === SyncnotesPipelineStatus.INSUFFICIENT_CONTENT
          ? SyncnotesErrorCode.NORMALIZATION_INSUFFICIENT_CONTENT
          : SyncnotesErrorCode.NORMALIZATION_FAILED);
      const errorMessage = sanitizeNormalizationErrorMessage(
        rawNorm.error?.message ?? SyncnotesErrorMessage.NORMALIZATION_FAILED,
      );

      await this.markNormalizationFailed(
        newVersion.id,
        operation.id,
        errorCode,
        errorMessage,
        false,
      );

      return buildFailedNormalizationResult({
        status: rawNorm.status,
        material,
        rawNorm,
        versionId: newVersion.id,
        versionNumber: newVersion.versionNumber,
        sourceVersionId,
        sourceVersionNumber,
        operationId: operation.id,
        documentId,
        errorCode,
        errorMessage,
        normalizedCharCount: rawNorm.normalizedCharCount,
        requiresReview: rawNorm.requiresReview,
      });
    }

    return this.persistNormalizedFragments({
      material,
      rawNorm,
      newVersionId: newVersion.id,
      newVersionNumber: newVersion.versionNumber,
      operationId: operation.id,
      sourceVersionId,
      sourceVersionNumber,
      documentId,
      explicitIdempotencyKey,
      correlationId,
    });
  }

  private async tryDeduplicateByExplicitKey(
    material: LoadedMaterialRecord,
    rawNorm: RawContentNormalizationResult,
    explicitIdempotencyKey: string,
    sourceVersionId: string | null,
    sourceVersionNumber: number | null,
  ): Promise<MaterialNormalizationResult | null> {
    const existingByKey = await this.prisma.processingOperation.findUnique({
      where: { idempotencyKey: explicitIdempotencyKey },
    });
    if (!existingByKey) {
      return null;
    }

    const existingVersion =
      existingByKey.versionId !== null
        ? material.versions.find((v) => v.id === existingByKey.versionId)
        : undefined;

    const samePayload =
      existingByKey.materialId === material.id &&
      existingByKey.operationType === OperationType.NORMALIZE &&
      existingVersion !== undefined &&
      existingVersion.checksum === rawNorm.normalizationChecksum;

    if (!samePayload) {
      throw new ConflictException({
        code: SyncnotesErrorCode.NORMALIZATION_IDEMPOTENCY_CONFLICT,
        message: SyncnotesErrorMessage.NORMALIZATION_IDEMPOTENCY_CONFLICT,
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

  private async tryDeduplicateByChecksumOrKey(
    material: LoadedMaterialRecord,
    rawNorm: RawContentNormalizationResult,
    effectiveIdempotencyKey: string | null,
    sourceVersionId: string | null,
    sourceVersionNumber: number | null,
  ): Promise<MaterialNormalizationResult | null> {
    const expectedVersionStatus: MaterialVersionStatus =
      rawNorm.status === SyncnotesPipelineStatus.NORMALIZED
        ? MaterialVersionStatus.READY
        : MaterialVersionStatus.FAILED;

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

    if (effectiveIdempotencyKey === null) {
      return null;
    }

    const existingAutoOp = await this.prisma.processingOperation.findUnique({
      where: { idempotencyKey: effectiveIdempotencyKey },
    });
    if (
      !existingAutoOp ||
      existingAutoOp.materialId !== material.id ||
      existingAutoOp.versionId === null
    ) {
      return null;
    }

    const existingVersion = await this.prisma.materialVersion.findUnique({
      where: { id: existingAutoOp.versionId },
      include: { operations: { orderBy: { createdAt: SyncnotesSortOrder.DESC } } },
    });
    if (!existingVersion) {
      return null;
    }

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

  private async createNormalizeOperationOrDeduplicate(params: {
    material: LoadedMaterialRecord;
    newVersionId: string;
    effectiveIdempotencyKey: string | null;
    rawNorm: RawContentNormalizationResult;
    sourceVersionId: string | null;
    sourceVersionNumber: number | null;
  }): Promise<{ id: string; status: OperationStatus } | MaterialNormalizationResult> {
    const retentionUntil = calculateOperationRetentionUntil();
    try {
      return await this.prisma.processingOperation.create({
        data: {
          materialId: params.material.id,
          versionId: params.newVersionId,
          operationType: OperationType.NORMALIZE,
          status: OperationStatus.PROCESSING,
          idempotencyKey: params.effectiveIdempotencyKey,
          startedAt: new Date(),
          retentionUntil,
        },
      });
    } catch (createOpError) {
      await this.safeDeleteEmptyVersion(params.newVersionId);
      if (
        !isUniqueConstraintError(createOpError) ||
        params.effectiveIdempotencyKey === null
      ) {
        throw createOpError;
      }

      const winningOp = await this.prisma.processingOperation.findUnique({
        where: { idempotencyKey: params.effectiveIdempotencyKey },
      });
      if (winningOp && winningOp.versionId) {
        const winningVersion = await this.prisma.materialVersion.findUnique({
          where: { id: winningOp.versionId },
          include: {
            operations: { orderBy: { createdAt: SyncnotesSortOrder.DESC } },
          },
        });
        if (
          winningVersion &&
          winningOp.materialId === params.material.id &&
          winningVersion.checksum === params.rawNorm.normalizationChecksum
        ) {
          return this.buildResultFromExistingNormalizedVersion({
            material: params.material,
            version: winningVersion,
            existingOperation: winningOp,
            deduplicated: true,
            fallbackFormat: params.rawNorm.format,
            fallbackSourceVersionId: params.sourceVersionId,
            fallbackSourceVersionNumber: params.sourceVersionNumber,
            fallbackWarnings: params.rawNorm.warnings,
            fallbackDocumentLanguage: params.rawNorm.documentLanguage,
            fallbackSourceBlockCount: params.rawNorm.sourceBlockCount,
          });
        }
      }

      throw new ConflictException({
        code: SyncnotesErrorCode.NORMALIZATION_IDEMPOTENCY_CONFLICT,
        message: SyncnotesErrorMessage.NORMALIZATION_IDEMPOTENCY_CONFLICT,
      });
    }
  }

  private async persistNormalizedFragments(params: {
    material: LoadedMaterialRecord;
    rawNorm: RawContentNormalizationResult;
    newVersionId: string;
    newVersionNumber: number;
    operationId: string;
    sourceVersionId: string | null;
    sourceVersionNumber: number | null;
    documentId: string | null;
    explicitIdempotencyKey: string | null;
    correlationId?: string;
  }): Promise<MaterialNormalizationResult> {
    const {
      material,
      rawNorm,
      newVersionId,
      newVersionNumber,
      operationId,
      sourceVersionId,
      sourceVersionNumber,
      documentId,
      explicitIdempotencyKey,
      correlationId,
    } = params;

    try {
      const enrichedFragments = enrichNormalizedFragments(rawNorm.fragments, {
        material,
        versionId: newVersionId,
        versionNumber: newVersionNumber,
        sourceVersionId,
        sourceVersionNumber,
        documentId,
      });

      const updatedVersion = await this.prisma.materialVersion.update({
        where: { id: newVersionId },
        data: {
          status: MaterialVersionStatus.READY,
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
            orderBy: { ordinal: SyncnotesSortOrder.ASC },
          },
        },
      });

      const completedAt = this.clock.now();
      await this.prisma.processingOperation.update({
        where: { id: operationId },
        data: {
          status: OperationStatus.SUCCEEDED,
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
            operationId,
            correlationId: resolveSyncnotesCorrelationId(
              correlationId,
              `${SyncnotesCorrelationPrefix.DEFAULT}${operationId}`,
            ),
            occurredAt: completedAt,
          }),
        this.logger,
        `content normalization completion for material ${material.id} v${updatedVersion.versionNumber}`,
      );

      const persistedFragments = mapPersistedNormalizedFragments(
        updatedVersion.blocks,
        enrichedFragments,
        {
          materialId: material.id,
          versionNumber: updatedVersion.versionNumber,
          sourceVersionId,
          sourceVersionNumber,
        },
      );

      return {
        status: SyncnotesPipelineStatus.NORMALIZED,
        deduplicated: false,
        format: rawNorm.format,
        materialId: material.id,
        subjectId: material.subjectId,
        periodId: material.periodId,
        versionId: updatedVersion.id,
        versionNumber: updatedVersion.versionNumber,
        versionStatus: MaterialVersionStatus.READY,
        sourceVersionId,
        sourceVersionNumber,
        operationId,
        operationStatus: OperationStatus.SUCCEEDED,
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
      const errorMessage = sanitizeNormalizationErrorMessage(
        persistError instanceof Error && persistError.message.trim().length > 0
          ? persistError.message
          : SyncnotesErrorMessage.NORMALIZATION_PERSIST_FAILED,
      );
      await this.markNormalizationFailed(
        newVersionId,
        operationId,
        SyncnotesErrorCode.NORMALIZATION_FAILED,
        errorMessage,
        explicitIdempotencyKey === null,
      );

      return buildFailedNormalizationResult({
        status: SyncnotesPipelineStatus.FAILED,
        material,
        rawNorm,
        versionId: newVersionId,
        versionNumber: newVersionNumber,
        sourceVersionId,
        sourceVersionNumber,
        operationId,
        documentId,
        errorCode: SyncnotesErrorCode.NORMALIZATION_FAILED,
        errorMessage,
        normalizedCharCount: 0,
        requiresReview: false,
      });
    }
  }

  private async findMaterialAggregate(
    materialId: string,
  ): Promise<LoadedMaterialRecord | null> {
    return (await this.prisma.studyMaterial.findUnique({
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
    })) as LoadedMaterialRecord | null;
  }

  private async loadValidatedMaterial(
    materialIdRaw: string,
    ownerId: string | undefined,
    requireActive: boolean,
  ): Promise<LoadedMaterialRecord> {
    const materialId = assertValidMaterialId(materialIdRaw);
    const material = await this.findMaterialAggregate(materialId);

    if (!material) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
        message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
      });
    }

    assertMaterialOwnership(material.owner, ownerId);

    if (requireActive && material.status !== MaterialStatus.ACTIVE) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.MATERIAL_NOT_ACTIVE,
        message: SyncnotesErrorMessage.MATERIAL_NOT_ACTIVE_NORM,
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
          code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
          message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
        });
      }
      const matched = material.versions.find(
        (version) => version.id === trimmedId,
      );
      if (!matched) {
        throw new NotFoundException({
          code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
          message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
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
          code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
          message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
        });
      }
      const matched = material.versions.find(
        (version) => version.versionNumber === input.sourceVersionNumber,
      );
      if (!matched) {
        throw new NotFoundException({
          code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
          message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
        });
      }
      const alreadyNormalized = await this.isVersionNormalized(matched);
      return { version: matched, alreadyNormalized };
    }

    for (const version of material.versions) {
      if (!(await this.isVersionNormalized(version))) {
        return { version, alreadyNormalized: false };
      }
    }

    if (!input.forceNewVersion && material.versions.length > 0) {
      return { version: material.versions[0]!, alreadyNormalized: true };
    }

    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
      message: SyncnotesErrorMessage.NO_EXTRACTED_VERSION_AVAILABLE,
    });
  }

  private async isVersionNormalized(
    version: LoadedVersionSummary,
  ): Promise<boolean> {
    if (isVersionMarkedNormalized(version)) {
      return true;
    }
    if (version.status !== MaterialVersionStatus.READY) {
      return false;
    }
    const sampleBlocks = await this.prisma.contentBlock.findMany({
      where: { versionId: version.id },
      orderBy: { ordinal: SyncnotesSortOrder.ASC },
      take: 1,
    });
    const first = sampleBlocks[0];
    if (!first) {
      return false;
    }
    return asRecord(first.sourceLocator).normalized === true;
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
    const blocks = await this.prisma.contentBlock.findMany({
      where: { versionId: params.version.id },
      orderBy: { ordinal: SyncnotesSortOrder.ASC },
    });
    return buildExistingNormalizationResult({ ...params, blocks });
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
        data: { status: MaterialVersionStatus.FAILED },
      });
      await this.prisma.processingOperation.update({
        where: { id: operationId },
        data: {
          status: OperationStatus.FAILED,
          completedAt: new Date(),
          errorCode,
          errorMessage,
          ...(clearIdempotencyKey ? { idempotencyKey: null } : {}),
        },
      });
    } catch (persistError) {
      this.logger.error(
        `Failed to persist FAILED normalization state for operation ${operationId}: ${
          persistError instanceof Error
            ? persistError.message
            : UNKNOWN_ERROR_MESSAGE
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
