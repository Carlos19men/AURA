import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MaterialStatus, MaterialVersionStatus } from '@prisma/client';
import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesFormat,
  SyncnotesPipelineStatus,
} from '../syncnotes.constants.js';
import { NormalizationRepository } from '../infrastructure/persistence/normalization.repository.js';
import { MaterialAccessRepository } from '../infrastructure/persistence/material-access.repository.js';
import { MaterialAccessService } from './material-access.service.js';
import {
  normalizeExtractedBlocks,
  normalizeExtractionOutput,
} from '../domain/content-normalizer.js';
import type {
  ContentNormalizationErrorCode,
  GetNormalizedFragmentsInput,
  MaterialNormalizationResult,
  NormalizationOptions,
  NormalizeBlocksInput,
  NormalizedFragmentsView,
  NormalizeExtractionResultInput,
  NormalizeMaterialVersionInput,
  RawContentNormalizationResult,
  SupportedExtractionResult,
} from '../domain/content-normalization.types.js';
import { SyncnotesDomainEventPublisherService } from '../infrastructure/domain-event-publisher.service.js';
import {
  SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
  type SyncnotesDomainEventPublisher,
} from '../domain/domain-events.types.js';
import {
  SYNCNOTES_CLOCK,
  SYSTEM_SYNCNOTES_CLOCK,
  type SyncnotesClock,
} from '../infrastructure/syncnotes.config.js';
import {
  assertMaterialOwnership,
  assertValidMaterialId,
} from './extraction/extraction-common.helpers.js';
import type { LoadedMaterialRecord } from './normalization/normalization-types.js';
import {
  assertMaterialMatchesExtraction,
  buildAutoNormalizationKey,
  buildNormalizationOptions,
  isNormalizeBlocksInput,
  resolveExtractionSourceVersion,
  resolveMaterialSourceFormat,
  resolveTargetNormalizedVersion,
  resolveVersionFormat,
  sanitizeNormalizationErrorMessage,
  validateOptionalIdempotencyKey,
} from './normalization/normalization-validation.helpers.js';
import {
  buildFailedNormalizationResult,
  hydratePersistedFragment,
} from './normalization/normalization-mapping.helpers.js';
import {
  buildNormalizedFragmentsView,
  normalizeSourceVersionBlocks,
} from './normalization/normalization-orchestration.helpers.js';
import {
  buildResultFromExistingNormalizedVersion,
  createNormalizeOperationOrDeduplicate,
  markNormalizationFailed,
  persistNormalizedFragments,
  resolveNormalizationSourceVersion,
  tryDeduplicateByChecksumOrKey,
  tryDeduplicateByExplicitKey,
} from './normalization/normalization-persistence.helpers.js';

@Injectable()
export class ContentNormalizationService {
  private readonly logger = new Logger(ContentNormalizationService.name);
  private readonly access: MaterialAccessService;
  private readonly clock: SyncnotesClock;
  private readonly eventPublisher: SyncnotesDomainEventPublisher;

  constructor(
    private readonly repository: NormalizationRepository,
    @Optional()
    materialAccess?: MaterialAccessService,
    @Optional()
    @Inject(SYNCNOTES_DOMAIN_EVENT_PUBLISHER)
    eventPublisher?: SyncnotesDomainEventPublisher,
    @Optional()
    @Inject(SYNCNOTES_CLOCK)
    clock?: SyncnotesClock,
  ) {
    this.access =
      materialAccess ??
      new MaterialAccessService(
        new MaterialAccessRepository(this.repository.prismaService),
      );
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

    const resolvedSource = await resolveNormalizationSourceVersion(
      this.repository,
      material,
      input,
    );
    if (resolvedSource.alreadyNormalized) {
      return buildResultFromExistingNormalizedVersion(this.repository, {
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

    const sourceBlocks = await this.repository.findContentBlocksByVersion(
      sourceVersion.id,
    );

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

    const rawNorm = normalizeSourceVersionBlocks({
      sourceVersion,
      sourceBlocks,
      format,
      normalizationOptions,
    });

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
    const blocks = await this.repository.findContentBlocksByVersion(
      targetVersion.id,
    );

    const fallbackFormat = resolveVersionFormat(blocks, material.sources[0]);
    const fragments = blocks.map((block) =>
      hydratePersistedFragment(
        block,
        material,
        targetVersion.versionNumber,
        fallbackFormat ?? SyncnotesFormat.PDF,
      ),
    );

    return buildNormalizedFragmentsView({
      material,
      targetVersion,
      fragments,
      fallbackFormat,
    });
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
      const existing = await tryDeduplicateByExplicitKey({
        repository: this.repository,
        material,
        rawNorm,
        explicitIdempotencyKey,
        sourceVersionId,
        sourceVersionNumber,
      });
      if (existing) {
        return existing;
      }
    }

    if (!forceNewVersion) {
      const existing = await tryDeduplicateByChecksumOrKey({
        repository: this.repository,
        material,
        rawNorm,
        effectiveIdempotencyKey,
        sourceVersionId,
        sourceVersionNumber,
      });
      if (existing) {
        return existing;
      }
    }

    const nextVersionNumber = (material.versions[0]?.versionNumber ?? 0) + 1;
    const newVersion = await this.repository.createProcessingVersion({
      materialId: material.id,
      versionNumber: nextVersionNumber,
      checksum: rawNorm.normalizationChecksum,
    });

    const createdOpOrResult = await createNormalizeOperationOrDeduplicate({
      repository: this.repository,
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

      await markNormalizationFailed({
        repository: this.repository,
        logger: this.logger,
        versionId: newVersion.id,
        operationId: operation.id,
        errorCode,
        errorMessage,
        clearIdempotencyKey: false,
      });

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

    return persistNormalizedFragments({
      repository: this.repository,
      eventPublisher: this.eventPublisher,
      clock: this.clock,
      logger: this.logger,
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

  private async findMaterialAggregate(
    materialId: string,
  ): Promise<LoadedMaterialRecord | null> {
    return (await this.repository.findMaterialAggregate(
      materialId,
    )) as LoadedMaterialRecord | null;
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
}
